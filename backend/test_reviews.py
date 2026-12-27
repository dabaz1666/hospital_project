import unittest
import asyncio
from uuid import uuid4

from fastapi.testclient import TestClient

from app.auth import current_user
from app.main import app
from app.repository import Repository, SAMPLE_VISITORS


class Reviews(unittest.TestCase):
    def setUp(self):
        self.repo = Repository()
        self.repo.demo_mode = True
        self.original = app.state.repository
        app.state.repository = self.repo
        self.addCleanup(setattr, app.state, "repository", self.original)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.owner = str(uuid4())
        self.visitor_account = str(uuid4())
        self.visitor = SAMPLE_VISITORS[0]["id"]
        self.repo.demo_links[self.visitor] = self.visitor_account
        self.user = {"role": "patient", "id": self.owner}
        app.dependency_overrides[current_user] = lambda: self.user
        self.addCleanup(app.dependency_overrides.pop, current_user)

    def visit(self, status="completed", day="2001-01-01", owner=None, visitor=None):
        visit = str(uuid4())
        self.repo.demo_requests.append(dict(id=visit, patient_id=owner or self.owner,
                                      visitor_id=visitor or self.visitor, status=status,
                                      visit_date=day, start_time="10:00", duration_hours=1))
        return visit

    def post(self, visit, payload=None):
        return self.client.post(f"/api/reviews/visits/{visit}",
                                json=payload if payload is not None else {"rating":4, "comment":"  great  "})

    def test_validation_ownership_completion_duplicate_and_redaction(self):
        good = self.visit()
        for invalid in ({"rating":0}, {"rating":6}, {"rating":1.5}, {"rating":True},
                        {"rating":"5"}, {"rating":5,"comment":"x"*1001}, {"rating":5,"visitor_id": self.visitor}):
            self.assertEqual(self.post(good, invalid).status_code, 422)
        for invalid_visit in (self.visit("pending"), self.visit("confirmed"), self.visit("cancelled"),
                              self.visit(day="2099-01-01"), self.visit(owner=str(uuid4()))):
            self.assertEqual(self.post(invalid_visit).status_code, 404)
        self.assertEqual(len(self.client.get("/api/reviews/visits").json()), 1)
        success = self.post(good)
        self.assertEqual(success.status_code, 201)
        self.assertEqual(success.json()["comment"], "great")
        self.assertEqual(set(success.json()), {"id","rating","comment","created_at"})
        self.assertEqual(self.post(good).status_code, 409)
        self.assertTrue(self.client.get("/api/reviews/visits").json()[0]["reviewed"])
        self.user = {"role":"visitor", "id":self.visitor_account}
        self.assertEqual(self.post(good).status_code, 403)
        self.assertEqual(self.client.get("/api/reviews/visits").status_code, 403)
        mine = self.client.get("/api/reviews/mine").json()
        self.assertEqual(mine["review_count"], 1)
        self.assertEqual(mine["average_rating"], 4)
        self.assertEqual(set(mine["reviews"][0]), {"id","rating","comment","created_at"})
        self.user["id"] = str(uuid4())
        self.assertIsNone(self.client.get("/api/reviews/mine").json())

    def test_average_and_all_sort_orders(self):
        for rating in (3, 5, 1):
            self.assertEqual(self.post(self.visit(), {"rating": rating}).status_code, 201)
        path = f"/api/reviews/visitors/{self.visitor}"
        for sort, expected in (("newest",[1,5,3]),("oldest",[3,5,1]),("rating_high",[5,3,1]),("rating_low",[1,3,5])):
            r = self.client.get(path, params={"sort":sort})
            self.assertEqual(r.status_code, 200)
            data=r.json()
            self.assertEqual(data["review_count"],3)
            self.assertEqual(data["average_rating"],3)
            self.assertEqual([review["rating"] for review in data["reviews"]],expected)
            self.assertIn("no-store",r.headers["cache-control"])
        empty = self.client.get(f"/api/reviews/visitors/{SAMPLE_VISITORS[1]['id']}").json()
        self.assertIsNone(empty["average_rating"])
        self.assertEqual(empty["review_count"],0)

    def test_new_review_updates_directory_rating_and_filter(self):
        self.assertEqual(self.post(self.visit(), {"rating": 2}).status_code, 201)
        directory = asyncio.run(self.repo.list_visitors())
        visitor = next(row for row in directory if row["id"] == self.visitor)
        self.assertEqual(visitor["rating"], 2)
        filtered = asyncio.run(self.repo.list_visitors(min_rating=3))
        self.assertNotIn(self.visitor, [v["id"] for v in filtered])

    def test_admin_completion_only_for_elapsed_confirmed(self):
        visit = self.visit("confirmed")
        path = f"/api/visit-requests/{visit}/complete"
        self.assertEqual(self.client.post(path).status_code,403)
        self.user["role"]="admin"
        self.assertEqual(self.client.post(path).status_code,200)
        self.assertEqual(self.client.post(path).status_code,404)
        for bad in (self.visit("pending"), self.visit("cancelled"), self.visit("confirmed","2099-01-01")):
            self.assertEqual(self.client.post(f"/api/visit-requests/{bad}/complete").status_code,404)
        self.user["role"]="patient"
        self.assertEqual(self.post(visit).status_code,201)


if __name__ == "__main__":
    unittest.main()
