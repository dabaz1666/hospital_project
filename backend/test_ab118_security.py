import unittest
from fastapi.testclient import TestClient

from app import auth
from app.main import app


class AB118AuthSessionTests(unittest.TestCase):
    def setUp(self):
        auth.sessions.clear()
        self.client = TestClient(app)

    def tearDown(self):
        auth.sessions.clear()

    def test_session_without_cookie_returns_null_user(self):
        res = self.client.get("/api/auth/session")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {"user": None})

    def test_logout_invalidates_stored_session(self):
        token = "test-token-123"
        auth.sessions[token] = ({"id": "u1", "role": "patient"}, 9999999999.0)
        self.client.cookies.set(auth.COOKIE, token)

        logout_res = self.client.post("/api/auth/logout")
        self.assertIn(logout_res.status_code, (200, 204))
        self.assertNotIn(token, auth.sessions)

        session_res = self.client.get("/api/auth/session")
        self.assertEqual(session_res.status_code, 401)


if __name__ == "__main__":
    unittest.main()
