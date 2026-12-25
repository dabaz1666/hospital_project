"""Exercise GET /api/visitors authentication, filtering, redaction, and empty states."""
import unittest
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from app.auth import COOKIE, current_user
from app.main import app, repository
from app.repository import PUBLIC_VISITOR_FIELDS, SAMPLE_VISITORS


def _visitor_row(**overrides):
    base = dict(SAMPLE_VISITORS[0])
    base.update(overrides)
    return base


class VisitorsApiContract(unittest.TestCase):
    def setUp(self):
        self.account = str(uuid4())
        self.client = TestClient(app, base_url="https://testserver")
        self.addCleanup(self.client.close)
        self.client.cookies.set(COOKIE, "patient")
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
                "id": self.account, "email": "user@example.com", "app_metadata": {"role": role},
            })
        self.calls.append(request)
        return httpx.Response(self.status, json=self.result)

    def test_unauthenticated_and_expired_sessions_rejected_before_db(self):
        self.client.cookies.clear()
        self.assertEqual(self.client.get("/api/visitors").status_code, 401)
        self.client.cookies.set(COOKIE, "expired")
        self.assertEqual(self.client.get("/api/visitors").status_code, 401)
        self.assertEqual(self.calls, [])

    def test_visitor_role_is_forbidden_before_db(self):
        self.client.cookies.set(COOKIE, "visitor")
        response = self.client.get("/api/visitors")
        self.assertEqual(response.status_code, 403)
        self.assertIn("no-store", response.headers["cache-control"])
        self.assertEqual(self.calls, [])

    def test_patient_and_admin_receive_only_verified_public_fields(self):
        self.result = [
            _visitor_row(
                account_id=str(uuid4()),
                email="secret@example.com",
                phone="050-0000000",
                age=32,
                gender="female",
                notes="private-note",
                room="204",
                department="secret-ward",
                password_hash="secret-hash",
            ),
            _visitor_row(id=str(uuid4()), name="Unverified Visitor", verified=False),
            _visitor_row(id=str(uuid4()), name="Missing Verified Flag", verified=None),
        ]
        allowed = set(PUBLIC_VISITOR_FIELDS)
        for role in ("patient", "admin"):
            with self.subTest(role=role):
                self.client.cookies.set(COOKIE, role)
                response = self.client.get("/api/visitors")
                self.assertEqual(response.status_code, 200)
                self.assertIn("private", response.headers["cache-control"])
                self.assertIn("no-store", response.headers["cache-control"])
                body = response.json()
                self.assertEqual(len(body), 1)
                self.assertEqual(set(body[0]), allowed)
                for forbidden in (
                    "secret@example.com",
                    "050-0000000",
                    "private-note",
                    "secret-ward",
                    "secret-hash",
                    "Unverified Visitor",
                    "Missing Verified Flag",
                ):
                    self.assertNotIn(forbidden, response.text)
                params = self.calls[-1].url.params
                self.assertEqual(set(params["select"].split(",")), allowed)
                self.assertEqual(params["verified"], "eq.true")
                self.assertEqual(params["order"], "rating.desc")
                self.assertNotIn("hospital", params)

    def test_hospital_filter_trims_and_strips_postgrest_delimiters(self):
        response = self.client.get("/api/visitors", params={"hospital": "  איכילוב*,()%  "})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])
        self.assertEqual(self.calls[-1].url.params["hospital"], "ilike.*איכילוב*")

        self.calls.clear()
        empty_filter = self.client.get("/api/visitors", params={"hospital": "   "})
        self.assertEqual(empty_filter.status_code, 200)
        self.assertNotIn("hospital", self.calls[-1].url.params)

        self.calls.clear()
        wildcards_only = self.client.get("/api/visitors", params={"hospital": "***%%"})
        self.assertEqual(wildcards_only.status_code, 200)
        self.assertEqual(wildcards_only.json(), [])
        self.assertEqual(self.calls, [])

    def test_combined_filters_and_sort_sent_to_supabase(self):
        self.result = [
            _visitor_row(id=str(uuid4()), name="Matches Interest", interests=["שחמט", "מוזיקה"]),
            _visitor_row(id=str(uuid4()), name="Different Interest", interests=["קריאה"]),
        ]
        response = self.client.get(
            "/api/visitors",
            params={
                "hospital": "איכילוב",
                "language": 'רוסית{}*"',
                "interest": "מוזיק",
                "max_rate": 80,
                "min_rating": 4.5,
                "sort": "rate_asc",
            },
        )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual([v["name"] for v in body], ["Matches Interest"])
        params = self.calls[-1].url.params
        self.assertEqual(params["verified"], "eq.true")
        self.assertEqual(params["hospital"], "ilike.*איכילוב*")
        self.assertEqual(params["languages"], 'cs.{"רוסית"}')
        self.assertEqual(params["hourly_rate"], "lte.80")
        self.assertEqual(params["rating"], "gte.4.5")
        self.assertEqual(params["order"], "hourly_rate.asc,rating.desc")

    def test_invalid_filter_bounds_and_sort_return_422(self):
        for params in ({"max_rate": -1}, {"max_rate": 1001}, {"min_rating": 5.1}, {"sort": "name;drop"}):
            with self.subTest(params=params):
                response = self.client.get("/api/visitors", params=params)
                self.assertEqual(response.status_code, 422)
        self.assertEqual(self.calls, [])

    def test_empty_and_all_unverified_results_return_200_empty_list(self):
        self.result = []
        response = self.client.get("/api/visitors")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])

        self.result = [_visitor_row(verified=False)]
        response = self.client.get("/api/visitors")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])

    def test_database_failure_and_malformed_payload_return_502_without_leaks(self):
        self.status = 503
        self.result = {"message": "sensitive-db-details", "hint": "secret-token"}
        response = self.client.get("/api/visitors")
        self.assertEqual(response.status_code, 502)
        self.assertNotIn("sensitive-db-details", response.text)
        self.assertNotIn("secret-token", response.text)

        self.status = 200
        self.result = {"unexpected": "object"}
        response = self.client.get("/api/visitors")
        self.assertEqual(response.status_code, 502)
        self.assertNotIn("unexpected", response.text)


class VisitorsDemoModeTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        app.dependency_overrides[current_user] = lambda: {"id": str(uuid4()), "role": "patient"}
        self.addCleanup(app.dependency_overrides.pop, current_user)
        demo = patch.object(repository, "demo_mode", True)
        demo.start()
        self.addCleanup(demo.stop)

    def test_demo_filters_verified_and_hospital_case_insensitively(self):
        sample = [
            _visitor_row(hospital="Sheba Center", verified=True, account_id="hidden-id"),
            _visitor_row(id=str(uuid4()), name="Hidden", hospital="Sheba Center", verified=False),
        ]
        with patch("app.repository.SAMPLE_VISITORS", sample):
            response = self.client.get("/api/visitors", params={"hospital": "sheba"})
            self.assertEqual(response.status_code, 200)
            body = response.json()
            self.assertEqual(len(body), 1)
            self.assertEqual(set(body[0]), set(PUBLIC_VISITOR_FIELDS))
            self.assertNotIn("hidden-id", response.text)

            empty = self.client.get("/api/visitors", params={"hospital": "nonexistent"})
            self.assertEqual(empty.status_code, 200)
            self.assertEqual(empty.json(), [])

    def test_demo_supports_language_interest_rate_rating_and_sort(self):
        sample = [
            _visitor_row(
                id=str(uuid4()),
                name="A",
                hospital="H1",
                languages=["עברית", "רוסית"],
                interests=["שחמט"],
                hourly_rate=70,
                rating=4.8,
                verified=True,
            ),
            _visitor_row(
                id=str(uuid4()),
                name="B",
                hospital="H2",
                languages=["עברית", "אנגלית"],
                interests=["מוזיקה", "שיחה"],
                hourly_rate=55,
                rating=4.6,
                verified=True,
            ),
            _visitor_row(
                id=str(uuid4()),
                name="C",
                hospital="H3",
                languages=["עברית", "רוסית"],
                interests=["מוזיקה"],
                hourly_rate=90,
                rating=4.9,
                verified=True,
            ),
        ]
        with patch("app.repository.SAMPLE_VISITORS", sample):
            by_lang = self.client.get("/api/visitors", params={"language": "רוסית"}).json()
            self.assertEqual([v["name"] for v in by_lang], ["C", "A"])

            by_interest = self.client.get("/api/visitors", params={"interest": "מוזיק"}).json()
            self.assertEqual([v["name"] for v in by_interest], ["C", "B"])

            combined = self.client.get(
                "/api/visitors",
                params={"language": "עברית", "max_rate": 70, "min_rating": 4.5, "sort": "rate_asc"},
            ).json()
            self.assertEqual([v["name"] for v in combined], ["B", "A"])

            rate_desc = self.client.get("/api/visitors", params={"sort": "rate_desc"}).json()
            self.assertEqual([v["name"] for v in rate_desc], ["C", "A", "B"])
