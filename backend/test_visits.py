import unittest
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

from app.auth import current_user
from app.main import app, repository
from app.repository import SAMPLE_VISITORS


class VisitPrivacy(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.visitor = SAMPLE_VISITORS[0]["id"]
        self.user = {"id": str(uuid4()), "role": "patient"}
        self.owner = self.user["id"]
        self.link = str(uuid4())
        self.url = "/api/visit-requests"
        self.data = dict(visitor_id=self.visitor, requester_name="Private", phone="000000000",
                         hospital="Test", visit_date="2099-01-01", start_time="23:00",
                         duration_hours=2, notes="Secret")
        self.profile = dict(patientName="Private", hospital="Test", department="Ward",
                            room="15", preferredLanguage="hebrew")
        demo = patch.multiple(repository, demo_mode=True, demo_requests=[], demo_profiles={},
                              demo_links={self.visitor: self.link})
        demo.start()
        self.addCleanup(demo.stop)
        app.dependency_overrides[current_user] = lambda: self.user
        self.addCleanup(app.dependency_overrides.pop, current_user)

    def act(self, role, owner=None):
        self.user = {"id": owner or str(uuid4()), "role": role}

    def book(self, **changes):
        return self.client.post(self.url, json={**self.data, **changes})

    def test_access_lifetime_and_redaction(self):
        self.client.put("/api/me/patient", json=self.profile).raise_for_status()
        result = self.book()
        self.assertEqual(result.status_code, 201)
        self.assertEqual(set(result.json()), {"id", "visitor_id", "visit_date", "start_time", "duration_hours", "status"})
        path = self.url + "/" + result.json()["id"]
        patient = path + "/patient"
        self.act("visitor", self.link)
        self.assertEqual(self.client.get(patient).status_code, 404)
        self.assertEqual(self.client.post(path + "/confirm").status_code, 403)
        self.act("admin")
        self.assertEqual(self.client.get(self.url).json(), [result.json()])
        self.assertEqual(self.client.get(patient).status_code, 403)
        self.client.post(path + "/confirm").raise_for_status()
        self.act("visitor")
        self.assertEqual(self.client.get(patient).status_code, 404)
        self.assertEqual(self.client.get(self.url + "/mine").json(), [])
        self.act("visitor", self.link)
        result = self.client.get(patient)
        self.assertEqual(result.json(), self.profile)
        self.assertIn("no-store", result.headers["cache-control"])
        self.assertEqual(len(self.client.get(self.url + "/mine").json()), 1)
        self.act("patient")
        self.assertEqual(self.client.post(path + "/cancel").status_code, 404)
        self.act("patient", self.owner)
        self.client.post(path + "/cancel").raise_for_status()
        self.act("visitor", self.link)
        self.assertEqual(self.client.get(patient).status_code, 404)
        self.act("patient", self.owner)
        self.assertEqual(self.book().status_code, 201)

    def test_cross_midnight_overlap_and_adjacent_visits(self):
        self.assertEqual(self.book().status_code, 201)
        self.act("patient")
        self.assertEqual(self.book().status_code, 409)
        self.assertEqual(self.book(visit_date="2099-01-02", start_time="00:59").status_code, 409)
        self.assertEqual(self.book(visit_date="2099-01-02", start_time="01:00").status_code, 201)
        self.assertEqual(self.book(visitor_id=SAMPLE_VISITORS[1]["id"]).status_code, 201)

    def test_reject_spoofed_ownership_and_invalid_time_without_echo(self):
        for payload in ({"patient_id": self.link}, {"status": "confirmed"}, {"start_time": "10:00Z"}):
            response = self.book(**payload)
            self.assertEqual(response.status_code, 422)
            self.assertNotIn("Secret", response.text)
        self.act("visitor", self.link)
        self.assertEqual(self.book().status_code, 403)

    def test_unlinked_and_expired_visits_cannot_be_confirmed(self):
        self.client.put("/api/me/patient", json=self.profile).raise_for_status()
        expired = self.book(visit_date="2001-01-01").json()["id"]
        unlinked = self.book(visitor_id=SAMPLE_VISITORS[1]["id"]).json()["id"]
        self.act("admin")
        for visit in (expired, unlinked):
            self.assertEqual(self.client.post(f"{self.url}/{visit}/confirm").status_code, 404)

    def test_relink_cannot_transfer_medical_access(self):
        self.client.put("/api/me/patient", json=self.profile).raise_for_status()
        path = self.url + "/" + self.book().json()["id"]
        self.act("admin")
        self.client.post(path + "/confirm").raise_for_status()
        replacement = str(uuid4())
        repository.demo_links[self.visitor] = replacement
        for account in (self.link, replacement):
            self.act("visitor", account)
            self.assertEqual(self.client.get(path + "/patient").status_code, 404)

    def test_changed_hospital_is_private(self):
        self.client.put("/api/me/patient", json=self.profile).raise_for_status()
        path = self.url + "/" + self.book().json()["id"]
        self.act("admin")
        self.client.post(path + "/confirm").raise_for_status()
        self.act("patient", self.owner)
        self.client.put("/api/me/patient", json=dict(self.profile, hospital="Other")).raise_for_status()
        self.act("visitor", self.link)
        self.assertEqual(self.client.get(path + "/patient").status_code, 404)

    def test_approval_follows_room_edits_but_never_another_patient(self):
        self.client.put("/api/me/patient", json=self.profile).raise_for_status()
        path = self.url + "/" + self.book().json()["id"]
        self.act("admin")
        self.client.post(path + "/confirm").raise_for_status()
        for name, status in (("Private", 200), ("Other", 404), ("Private", 404)):
            self.act("patient", self.owner)
            edited = dict(self.profile, patientName=name, room="27")
            self.client.put("/api/me/patient", json=edited).raise_for_status()
            self.act("visitor", self.link)
            response = self.client.get(path + "/patient")
            self.assertEqual(response.status_code, status)
            if status == 200:
                self.assertEqual(response.json()["room"], "27")
