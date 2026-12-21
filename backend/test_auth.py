import unittest
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

from app.main import app, repository


class AuthTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app, base_url="https://testserver")
        self.credentials = {"email": f"{uuid4()}@example.com", "password": "test-only"}
        self.registration = dict(self.credentials, full_name="Test", role="patient")

    def test_demo_flow(self):
        with patch.object(repository, "demo_mode", True):
            c = self.client
            self.assertEqual(c.get("/api/visit-requests").status_code, 401)
            result = c.post("/api/auth/register", json=self.registration)
            self.assertEqual(result.status_code, 201)
            self.assertNotIn("password", result.text)
            self.assertIn("HttpOnly", result.headers["set-cookie"])
            self.assertEqual(c.get("/api/auth/session").json(), result.json())
            self.assertEqual(c.get("/api/visit-requests").status_code, 403)
            visitor = c.get("/api/visitors").json()[0]
            visit = dict(visitor_id=visitor["id"], requester_name="Test", phone="000000000",
                         hospital="Test", visit_date="2030-01-01", start_time="10:00")
            self.assertEqual(c.post("/api/visit-requests", json=visit).status_code, 201)
            c.post("/api/auth/logout")
            self.assertIsNone(c.get("/api/auth/session").json()["user"])
            wrong = dict(self.credentials, password="wrong")
            self.assertEqual(c.post("/api/auth/login", json=wrong).status_code, 401)
            login = c.post("/api/auth/login", json=dict(self.credentials, role="admin"))
            self.assertEqual(login.json()["user"]["role"], "patient")

    def test_reject_admin(self):
        response = self.client.post("/api/auth/register", json=dict(self.registration, role="admin"))
        self.assertEqual(response.status_code, 422)
        self.assertNotIn("test-only", response.text)

    @patch("app.auth.auth_request")
    def test_supabase(self, auth):
        with patch.object(repository, "demo_mode", False):
            c = self.client
            auth.return_value = {"id": "pending"}
            result = c.post("/api/auth/register", json=self.registration)
            self.assertTrue(result.json()["confirmation_required"])
            self.assertFalse(c.cookies)
            user = {"id": "1", "email": self.credentials["email"],
                    "user_metadata": {"role": "visitor"}}
            auth.return_value = {"user": user, "access_token": "private", "expires_in": 3600}
            result = c.post("/api/auth/login", json=self.credentials)
            self.assertEqual(result.status_code, 200)
            self.assertNotIn("private", result.text)
            auth.return_value = user
            self.assertEqual(c.get("/api/auth/session").json(), result.json())
            user["user_metadata"]["role"] = "admin"
            self.assertEqual(c.get("/api/visit-requests").status_code, 403)
            user["app_metadata"] = {"role": "admin"}
            with patch.object(repository, "list_visit_requests", return_value=[]):
                self.assertEqual(c.get("/api/visit-requests").status_code, 200)
            c.post("/api/auth/logout")
            self.assertFalse(c.cookies)
