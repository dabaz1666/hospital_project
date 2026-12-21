import unittest
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from app.main import app, repository


PATIENT = dict(patientName="Test", hospital="Hospital", department="Ward",
               room="12", preferredLanguage="hebrew")
VISITOR = dict(age=30, gender="other", languages=["עברית"], community="general",
               modestDress=False, transport="walking", interests=["music"], hourlyRate=0,
               availability=dict.fromkeys("sunday monday tuesday wednesday thursday friday saturday".split(),
                                          "unavailable"))


class Profiles(unittest.TestCase):
    def setUp(self):
        demo = patch.object(repository, "demo_mode", True)
        demo.start()
        self.addCleanup(demo.stop)

    def account(self, role):
        client = TestClient(app, base_url="https://testserver")
        credentials = dict(email=f"{uuid4()}@example.com", password="test-only")
        response = client.post("/api/auth/register", json=dict(credentials, full_name="Test", role=role))
        self.assertEqual(response.status_code, 201)
        return client, credentials

    def test_patient_update_and_isolation(self):
        url = "/api/me/patient"
        self.assertEqual(TestClient(app).get(url).status_code, 401)
        first, creds = self.account("patient")
        second, _ = self.account("patient")
        self.assertIsNone(first.get(url).json()["details"])
        self.assertEqual(first.put(url, json=PATIENT).json()["details"], PATIENT)
        edited = dict(PATIENT, room="13")
        self.assertEqual(first.put(url, json=edited).status_code, 200)
        self.assertIsNone(second.get(url).json()["details"])
        first.post("/api/auth/logout")
        self.assertEqual(first.get(url).status_code, 401)
        first.post("/api/auth/login", json=creds)
        result = first.get(url)
        self.assertIn("no-store", result.headers["cache-control"])
        self.assertEqual(result.json()["details"], edited)
        self.assertEqual(first.get("/api/me/visitor").status_code, 403)

    def test_review_and_availability(self):
        url = "/api/me/visitor"
        client, _ = self.account("visitor")
        self.assertFalse(client.put(url, json=VISITOR).json()["review_required"])
        edited = dict(VISITOR, availability=dict(VISITOR["availability"], monday="partial"))
        self.assertFalse(client.put(url, json=edited).json()["review_required"])
        self.assertEqual(client.get(url).json()["details"], edited)
        edited["age"] += 1
        self.assertTrue(client.put(url, json=edited).json()["review_required"])
        self.assertTrue(client.put(url, json=edited).json()["review_required"])
        self.assertEqual(client.put("/api/me/patient", json=PATIENT).status_code, 403)

    def test_invalid_data_and_owner_injection(self):
        client, _ = self.account("patient")
        for invalid in (dict(PATIENT, owner_id=str(uuid4())), dict(PATIENT, room=" "), VISITOR):
            response = client.put("/api/me/patient", json=invalid)
            self.assertEqual(response.status_code, 422)
            self.assertNotIn("Hospital", response.text)
        self.assertIsNone(client.get("/api/me/patient").json()["details"])

    def test_db_failure(self):
        client, _ = self.account("patient")
        with patch.object(repository, "account_profile", side_effect=httpx.HTTPError("private")):
            result = client.put("/api/me/patient", json=PATIENT)
            self.assertEqual(result.status_code, 502)
            self.assertNotIn("private", result.text)
