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

    def test_rejected_edits_preserve_saved_visitor_and_other_account(self):
        url = "/api/me/visitor"
        first, _ = self.account("visitor")
        second, _ = self.account("visitor")
        self.assertEqual(first.put(url, json=VISITOR).status_code, 200)
        other = dict(VISITOR, age=60, hourlyRate=1000)
        self.assertEqual(second.put(url, json=other).status_code, 200)
        for change in (
            {"age": 17}, {"age": 101}, {"hourlyRate": -1}, {"hourlyRate": 1001},
            {"languages": []}, {"interests": ["  "]}, {"availability": {}},
            {"availability": dict(VISITOR["availability"], monday="invalid")},
            {"review_required": False},
        ):
            with self.subTest(change=change):
                result = first.put(url, json={**VISITOR, **change})
                self.assertEqual(result.status_code, 422)
                self.assertEqual(first.get(url).json(), {"details": VISITOR, "review_required": False})
        self.assertEqual(second.get(url).json()["details"], other)

    def test_gender_change_requires_review_across_sessions(self):
        client, creds = self.account("visitor")
        url = "/api/me/visitor"
        client.put(url, json=VISITOR)
        edited = dict(VISITOR, gender="prefer-not-to-say")
        self.assertTrue(client.put(url, json=edited).json()["review_required"])
        client.post("/api/auth/logout")
        client.post("/api/auth/login", json=creds)
        edited["hourlyRate"] = 85
        self.assertEqual(client.put(url, json=edited).json(), {"details": edited, "review_required": True})
        self.assertEqual(client.put(url, json=dict(edited, review_required=False)).status_code, 422)
        self.assertTrue(client.get(url).json()["review_required"])

    def test_invalid_patient_edits_are_private_and_non_destructive(self):
        client, _ = self.account("patient")
        url = "/api/me/patient"
        self.assertEqual(client.put(url, json=PATIENT).status_code, 200)
        for field, value in (("patientName", " "), ("hospital", "A"), ("department", ""),
                             ("room", "X" * 21), ("preferredLanguage", "invalid")):
            with self.subTest(field=field):
                response = client.put(url, json={**PATIENT, field: value})
                self.assertEqual(response.status_code, 422)
                self.assertNotIn("Hospital", response.text)
                self.assertEqual(client.get(url).json()["details"], PATIENT)


class SupabaseProfileContract(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        from app.repository import Repository

        self.repo = Repository()
        self.repo.demo_mode = False
        self.repo.url = "https://profiles.invalid"
        self.repo.key = "test-only"
        self.owner = str(uuid4())

    def transport(self, handler):
        # Replace only the HTTP transport, leaving the real request construction intact.
        original = httpx.AsyncClient
        return patch("app.repository.httpx.AsyncClient", side_effect=lambda **kwargs:
                     original(transport=httpx.MockTransport(handler), **kwargs))

    async def test_read_filters_by_owner_and_kind(self):
        def handle(request):
            self.assertEqual(request.method, "GET")
            self.assertEqual(request.url.path, "/rest/v1/account_profiles")
            self.assertEqual(request.url.params["owner_id"], f"eq.{self.owner}")
            self.assertEqual(request.url.params["kind"], "eq.patient")
            self.assertEqual(request.url.params["select"], "details,review_required")
            return httpx.Response(200, json=[])

        with self.transport(handle):
            result = await self.repo.account_profile(self.owner, "patient")
        self.assertEqual(result, {"details": None, "review_required": False})

    async def test_upsert_targets_one_account_and_preserves_server_review_flag(self):
        import json

        expected = {"details": VISITOR, "review_required": True}

        def handle(request):
            self.assertEqual(request.method, "POST")
            self.assertEqual(request.url.path, "/rest/v1/account_profiles")
            self.assertEqual(request.url.params["on_conflict"], "owner_id,kind")
            self.assertIn("resolution=merge-duplicates", request.headers["Prefer"])
            self.assertIn("return=representation", request.headers["Prefer"])
            self.assertEqual(json.loads(request.content),
                             {"owner_id": self.owner, "kind": "visitor", "details": VISITOR})
            return httpx.Response(200, json=[expected])

        with self.transport(handle):
            self.assertEqual(await self.repo.account_profile(self.owner, "visitor", VISITOR), expected)

    async def test_empty_write_or_database_error_never_reports_success(self):
        for status in (200, 403, 503):
            with self.subTest(status=status), self.transport(lambda _: httpx.Response(status, json=[])):
                with self.assertRaises(httpx.HTTPError):
                    await self.repo.account_profile(self.owner, "patient", PATIENT)
