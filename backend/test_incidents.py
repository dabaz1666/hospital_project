import unittest
import asyncio
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from fastapi.testclient import TestClient

from app.auth import current_user
from app.main import app
from app.repository import Repository, SAMPLE_VISITORS


class Incidents(unittest.TestCase):
    def setUp(self):
        self.repo = Repository()
        self.repo.demo_mode = True
        previous = app.state.repository
        app.state.repository = self.repo
        self.addCleanup(setattr, app.state, "repository", previous)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.patient, self.visitor_account, self.admin, self.other = (str(uuid4()) for _ in range(4))
        self.visitor = SAMPLE_VISITORS[0]["id"]
        self.repo.demo_links[self.visitor] = self.visitor_account
        self.user = {"role": "patient", "id": self.patient}
        app.dependency_overrides[current_user] = lambda: self.user
        self.addCleanup(app.dependency_overrides.pop, current_user)

    def visit(self, status="completed", owner=None):
        visit = str(uuid4())
        self.repo.demo_requests.append(dict(id=visit, visitor_id=self.visitor,
            patient_id=owner or self.patient, approved_account_id=self.visitor_account,
            status=status, visit_date="2001-01-01", start_time="10:00", duration_hours=1))
        return visit

    def submit(self, visit, data=None):
        return self.client.post(f"/api/incidents/visits/{visit}",
            json=data if data is not None else {"category":"mismatch","description":"  Example incident  "})

    def role(self, role, user):
        self.user = {"role":role,"id":user}

    def resolve(self, ticket, data=None):
        return self.client.post(f"/api/incidents/{ticket}/resolve",
            json=data if data is not None else {"resolution":"Investigation concluded"})

    def test_submit_creates_private_ticket_and_blocks_release(self):
        visit = self.visit()
        self.visit("pending")
        self.visit("cancelled")
        self.visit(owner=self.other)
        elig = self.client.get("/api/incidents/visits")
        self.assertEqual(elig.status_code,200)
        self.assertEqual([r["id"] for r in elig.json()],[visit])
        response = self.submit(visit)
        self.assertEqual(response.status_code,201)
        result=response.json()
        self.assertTrue(result["release_blocked"])
        self.assertTrue(self.repo.demo_escrow_holds[visit])
        ticket = self.client.get("/api/incidents")
        self.assertIn("no-store",ticket.headers["cache-control"])
        self.assertEqual(len(ticket.json()),1)
        record=ticket.json()[0]
        self.assertEqual(record["id"],result["ticket_id"])
        self.assertEqual(record["description"],"Example incident")
        self.assertEqual(record["status"],"open")
        self.assertNotIn("reporter_id",record)
        self.assertTrue(self.client.get("/api/incidents/visits").json()[0]["has_open_report"])
        self.assertEqual(self.submit(visit).status_code,409)
        self.assertEqual(len(self.repo.demo_incidents),1)
        self.role("patient",self.other)
        self.assertEqual(self.client.get("/api/incidents").json(),[])
        self.assertEqual(self.submit(visit).status_code,404)
        self.role("visitor",self.visitor_account)
        # The other participant cannot see the first participant's allegation.
        self.assertEqual(self.client.get("/api/incidents").json(),[])

    def test_multiple_reports_hold_until_admin_resolves_all_and_can_reopen(self):
        visit=self.visit("confirmed")
        first=self.submit(visit).json()["ticket_id"]
        self.role("visitor",self.visitor_account)
        second=self.submit(visit,{"category":"inappropriate_behavior","description":"Other incident"}).json()["ticket_id"]
        self.assertEqual(self.resolve(second).status_code,403)
        self.role("admin",self.admin)
        self.assertEqual(self.client.get("/api/incidents/visits").status_code,403)
        self.assertEqual(self.submit(visit).status_code,403)
        self.assertEqual(len(self.client.get("/api/incidents").json()),2)
        self.assertEqual(self.resolve(first,{"resolution":"  "}).status_code,422)
        self.assertTrue(self.resolve(first).json()["release_blocked"])
        self.assertTrue(self.repo.demo_escrow_holds[visit])
        self.assertEqual(self.resolve(first).status_code,409)
        self.assertFalse(self.resolve(second).json()["release_blocked"])
        self.assertFalse(self.repo.demo_escrow_holds[visit])
        self.role("patient",self.patient)
        tickets=self.client.get("/api/incidents").json()
        self.assertEqual(len(tickets),1)
        self.assertEqual(tickets[0]["status"],"resolved")
        self.assertEqual(tickets[0]["resolution"],"Investigation concluded")
        self.assertFalse(tickets[0]["release_blocked"])
        self.assertEqual(self.submit(visit).status_code,201)
        self.assertTrue(self.repo.demo_escrow_holds[visit])

    def test_release_gate_fails_closed_until_investigation_ends(self):
        visit=self.visit()
        self.assertTrue(asyncio.run(self.repo.can_release_visit_escrow(visit)))
        self.assertFalse(asyncio.run(self.repo.can_release_visit_escrow(self.visit("confirmed"))))
        self.assertFalse(asyncio.run(self.repo.can_release_visit_escrow(str(uuid4()))))
        ticket=self.submit(visit).json()["ticket_id"]
        self.assertFalse(asyncio.run(self.repo.can_release_visit_escrow(visit)))
        self.role("admin",self.admin)
        self.assertEqual(self.resolve(ticket).status_code,200)
        self.assertTrue(asyncio.run(self.repo.can_release_visit_escrow(visit)))

    def test_invalid_and_spoofed_payloads_do_not_create_or_hold(self):
        visit=self.visit()
        for data in ({"category":"other","description":"Valid description"},
                     {"category":"mismatch","description":"    "},
                     {"category":"mismatch","description":"x"*1001},
                     {"category":"mismatch","description":"Valid description","reporter_id":self.other},
                     {"category":"mismatch","description":"Valid description","release_blocked":False}):
            response=self.submit(visit,data)
            self.assertEqual(response.status_code,422)
            self.assertNotIn("Valid description",response.text)
        for status in ("pending","cancelled"):
            self.assertEqual(self.submit(self.visit(status)).status_code,404)
        self.role("visitor",self.other)
        self.assertEqual(self.submit(visit).status_code,404)
        self.role("visitor",self.visitor_account)
        self.repo.demo_links[self.visitor]=self.other
        self.assertEqual(self.submit(visit).status_code,404)
        self.assertEqual(self.repo.demo_incidents,{})
        self.assertEqual(self.repo.demo_escrow_holds,{})

    def test_rpc_uses_session_identity_and_errors_are_sanitized(self):
        visit=self.visit()
        self.repo.demo_mode=False
        with patch.object(self.repo,"_visit_api",new_callable=AsyncMock) as rpc:
            rpc.return_value={"status":"created","ticket_id":str(uuid4()),"release_blocked":True}
            result=self.submit(visit)
            self.assertEqual(result.status_code,201)
            rpc.assert_awaited_once_with("POST","rpc/submit_visit_incident",data={
                "visit":visit,"actor":self.patient,"actor_role":"patient",
                "incident_category":"mismatch","incident_description":"Example incident"})
            rpc.return_value=[]
            self.assertEqual(self.submit(visit).status_code,502)
            rpc.return_value={"status":"duplicate"}
            self.assertEqual(self.submit(visit).status_code,409)
            rpc.return_value={"status":"unavailable"}
            self.assertEqual(self.submit(visit).status_code,404)
            self.role("admin",self.admin)
            ticket=str(uuid4())
            rpc.return_value={"status":"resolved","ticket_id":ticket,"release_blocked":False}
            self.assertEqual(self.resolve(ticket).status_code,200)
            rpc.assert_awaited_with("POST","rpc/resolve_visit_incident",data={
                "ticket":ticket,"staff":self.admin,"decision":"Investigation concluded"})


if __name__ == "__main__":
    unittest.main()
