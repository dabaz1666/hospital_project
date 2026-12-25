"""Exercise the HTTP boundary with synthetic Auth and PostgREST responses."""
import json
import unittest
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from app.auth import COOKIE
from app.main import app, repository


class VisitPrivacyContract(unittest.TestCase):
    def setUp(self):
        self.account = str(uuid4())
        self.visit = str(uuid4())
        self.path = f"/api/visit-requests/{self.visit}/patient"
        self.profile = dict(patientName="Test Person", hospital="Test Hospital",
                            department="Test Ward", room="101", preferredLanguage="hebrew")
        self.client = TestClient(app, base_url="https://testserver")
        self.addCleanup(self.client.close)
        self.client.cookies.set(COOKIE, "visitor")
        self.calls = []
        self.result = []
        self.status = 200
        original = httpx.AsyncClient
        for mock in (
            patch.multiple(repository, demo_mode=False, url="https://test.invalid", key="test-key"),
            patch("httpx.AsyncClient", side_effect=lambda **kw:
                  original(transport=httpx.MockTransport(self.respond), **kw)),
        ):
            mock.start()
            self.addCleanup(mock.stop)

    def respond(self, request):
        if request.url.path == "/auth/v1/user":
            role = request.headers["authorization"].removeprefix("Bearer ")
            if role == "expired":
                return httpx.Response(401, json={"error_code": "session_expired"})
            return httpx.Response(200, json={
                "id": self.account, "email": "test@example.com", "app_metadata": {"role": role},
            })
        self.calls.append(request)
        return httpx.Response(self.status, json=self.result)

    def test_missing_and_expired_sessions_stop_before_database(self):
        self.client.cookies.clear()
        self.assertEqual(self.client.get(self.path).status_code, 401)
        self.client.cookies.set(COOKIE, "expired")
        self.assertEqual(self.client.get(self.path).status_code, 401)
        self.assertEqual(self.calls, [])

    def test_patient_and_admin_cannot_read_visitor_only_endpoint(self):
        for role in ("patient", "admin"):
            self.client.cookies.set(COOKIE, role)
            self.assertEqual(self.client.get(self.path).status_code, 403)
        self.assertEqual(self.calls, [])

    def test_authorized_response_uses_session_and_disables_caching(self):
        self.result = [self.profile]
        response = self.client.get(self.path)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), self.profile)
        self.assertIn("no-store", response.headers["cache-control"])
        self.assertEqual(len(self.calls), 1)
        request = self.calls[0]
        self.assertEqual(request.url.path, "/rest/v1/rpc/visit_patient")
        self.assertEqual(json.loads(request.content), {"visit": self.visit, "viewer": self.account})

    def test_unavailable_visit_returns_no_details(self):
        response = self.client.get(self.path)
        self.assertEqual(response.status_code, 404)
        self.assertEqual(set(response.json()), {"detail"})
        self.assertEqual(len(self.calls), 1)

    def test_failed_database_response_is_not_forwarded(self):
        self.status = 503
        self.result = {"message": self.profile["patientName"], "details": self.profile}
        response = self.client.get(self.path)
        self.assertEqual(response.status_code, 502)
        for value in self.profile.values():
            self.assertNotIn(value, response.text)

    def test_schedule_only_requests_public_scheduling_fields(self):
        allowed = {"id", "visitor_id", "visit_date", "start_time", "duration_hours", "status"}
        for role in ("visitor", "patient", "admin"):
            with self.subTest(role=role):
                self.client.cookies.set(COOKIE, role)
                path = "/api/visit-requests" + ("" if role == "admin" else "/mine")
                self.result = [dict(id=self.visit, visitor_id=str(uuid4()), visit_date="2099-01-01",
                                    start_time="12:00", duration_hours=1, status="confirmed",
                                    phone="000000000", notes="private", **self.profile)]
                result = self.client.get(path)
                self.assertEqual(result.status_code, 200)
                self.assertEqual(set(result.json()[0]), allowed)
                self.assertIn("no-store", result.headers["cache-control"])
                params = self.calls[-1].url.params
                self.assertEqual(set(params["select"].split(",")), allowed)
                if role == "visitor":
                    self.assertEqual(params["approved_account_id"], f"eq.{self.account}")
                    self.assertEqual(params["status"], "eq.confirmed")
                if role == "patient":
                    self.assertEqual(params["patient_id"], f"eq.{self.account}")
