import unittest
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

from app.auth import current_user
from app.main import app, repository
from app.repository import SAMPLE_VISITORS


class AB117AuthorizationTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.visitor = SAMPLE_VISITORS[0]["id"]
        self.patient_id = str(uuid4())
        self.visitor_id = str(uuid4())
        self.other_patient_id = str(uuid4())
        self.user = {"id": self.patient_id, "role": "patient"}
        self.url = "/api/visit-requests"

        demo = patch.multiple(
            repository,
            demo_mode=True,
            demo_requests=[],
            demo_profiles={},
            demo_links={self.visitor: self.visitor_id},
        )
        demo.start()
        self.addCleanup(demo.stop)

        app.dependency_overrides[current_user] = lambda: self.user
        self.addCleanup(app.dependency_overrides.pop, current_user)

        profile = {
            "patientName": "Private",
            "hospital": "Test",
            "department": "Ward",
            "room": "15",
            "preferredLanguage": "hebrew",
        }
        self.client.put("/api/me/patient", json=profile).raise_for_status()

        payload = {
            "visitor_id": self.visitor,
            "requester_name": "Visitor",
            "phone": "000000000",
            "hospital": "Test",
            "visit_date": "2099-01-01",
            "start_time": "23:00",
            "duration_hours": 2,
            "notes": "Secret",
        }
        created = self.client.post(self.url, json=payload)
        self.assertEqual(created.status_code, 201)
        self.visit_id = created.json()["id"]

    def act(self, role, user_id=None):
        self.user = {"id": user_id or str(uuid4()), "role": role}

    def test_confirm_forbidden_for_non_owner_and_visitor(self):
        for role, uid in (("visitor", self.visitor_id), ("patient", self.other_patient_id)):
            with self.subTest(role=role):
                self.act(role, uid)
                res = self.client.post(f"{self.url}/{self.visit_id}/confirm")
                self.assertEqual(res.status_code, 403)
                body_text = res.text
                self.assertNotIn("Secret", body_text)
                self.assertNotIn("Ward", body_text)

    def test_cancel_hidden_for_unauthorized_caller(self):
        self.act("patient", self.other_patient_id)
        res = self.client.post(f"{self.url}/{self.visit_id}/cancel")
        self.assertIn(res.status_code, (403, 404))
        self.assertEqual(res.status_code, 404)
        self.assertNotIn("Secret", res.text)
        self.assertNotIn("Ward", res.text)


if __name__ == "__main__":
    unittest.main()
