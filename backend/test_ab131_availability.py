import unittest
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from app.main import app, repository

DEFAULT_AVAILABILITY = dict.fromkeys(
    "sunday monday tuesday wednesday thursday friday saturday".split(),
    "unavailable",
)
VISITOR_PROFILE = dict(
    age=30,
    gender="other",
    languages=["עברית"],
    community="general",
    modestDress=False,
    transport="walking",
    interests=["music"],
    hourlyRate=50,
    availability=dict(DEFAULT_AVAILABILITY),
)


class AvailabilityTests(unittest.TestCase):
    def setUp(self):
        demo = patch.object(repository, "demo_mode", True)
        demo.start()
        self.addCleanup(demo.stop)

    def account(self, role):
        client = TestClient(app, base_url="https://testserver")
        creds = dict(email=f"{uuid4()}@example.com", password="test-only")
        res = client.post("/api/auth/register", json=dict(creds, full_name="Test", role=role))
        self.assertEqual(res.status_code, 201)
        return client, creds

    def test_auth_and_roles(self):
        url = "/api/me/availability"
        self.assertEqual(TestClient(app).get(url).status_code, 401)
        patient, _ = self.account("patient")
        self.assertEqual(patient.get(url).status_code, 403)
        self.assertEqual(patient.put(url, json=DEFAULT_AVAILABILITY).status_code, 403)

    def test_get_put_isolation_and_review_flag(self):
        url = "/api/me/availability"
        first, _ = self.account("visitor")
        second, _ = self.account("visitor")

        initial = first.get(url)
        self.assertEqual(initial.status_code, 200)
        self.assertIn("no-store", initial.headers["cache-control"])
        self.assertEqual(initial.json(), DEFAULT_AVAILABILITY)

        self.assertFalse(first.put("/api/me/visitor", json=VISITOR_PROFILE).json()["review_required"])
        updated = dict(DEFAULT_AVAILABILITY, monday="available", wednesday="partial")
        res = first.put(url, json=updated)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), updated)

        profile = first.get("/api/me/visitor").json()
        self.assertEqual(profile["details"]["availability"], updated)
        self.assertEqual(profile["details"]["hourlyRate"], 50)
        self.assertFalse(profile["review_required"])
        self.assertEqual(second.get(url).json(), DEFAULT_AVAILABILITY)

    def test_validation_and_db_failure(self):
        url = "/api/me/availability"
        client, _ = self.account("visitor")
        for bad in (
            dict(DEFAULT_AVAILABILITY, monday="invalid"),
            dict(DEFAULT_AVAILABILITY, extra=True),
            {"monday": "available"},
        ):
            self.assertEqual(client.put(url, json=bad).status_code, 422)

        with patch.object(repository, "update_availability", side_effect=httpx.HTTPError("boom")):
            res = client.put(url, json=DEFAULT_AVAILABILITY)
            self.assertEqual(res.status_code, 502)
            self.assertNotIn("boom", res.text)
