import os
from uuid import uuid4

import httpx

from .schemas import VisitRequestCreate


SAMPLE_VISITORS = [
    {
        "id": "11111111-1111-4111-8111-111111111111",
        "name": "יוני כהן",
        "hospital": "שיבא תל השומר",
        "languages": ["עברית", "אנגלית"],
        "interests": ["שיחה", "מוזיקה"],
        "hourly_rate": 65,
        "rating": 4.9,
        "verified": True,
    },
    {
        "id": "22222222-2222-4222-8222-222222222222",
        "name": "נועה לוי",
        "hospital": "איכילוב",
        "languages": ["עברית", "רוסית"],
        "interests": ["קריאה", "שחמט"],
        "hourly_rate": 70,
        "rating": 4.8,
        "verified": True,
    },
    {
        "id": "33333333-3333-4333-8333-333333333333",
        "name": "אדם מזרחי",
        "hospital": "הדסה עין כרם",
        "languages": ["עברית", "ערבית"],
        "interests": ["שיחה", "ספורט"],
        "hourly_rate": 60,
        "rating": 4.7,
        "verified": True,
    },
]


class Repository:
    def __init__(self) -> None:
        self.url = os.getenv("SUPABASE_URL", "").rstrip("/")
        self.key = os.getenv("SUPABASE_SECRET_KEY", "")
        self.demo_mode = os.getenv("DEMO_MODE", "true").lower() == "true"
        self.demo_requests: list[dict] = []

    @property
    def uses_supabase(self) -> bool:
        return not self.demo_mode and bool(self.url and self.key)

    def _headers(self, prefer: str | None = None) -> dict[str, str]:
        headers = {
            "apikey": self.key,
            "Content-Type": "application/json",
        }
        if prefer:
            headers["Prefer"] = prefer
        return headers

    async def list_visitors(self, hospital: str | None = None) -> list[dict]:
        if not self.demo_mode and not self.uses_supabase:
            raise httpx.HTTPError("Missing Supabase settings")
        if self.demo_mode:
            if not hospital:
                return SAMPLE_VISITORS
            return [item for item in SAMPLE_VISITORS if hospital in item["hospital"]]

        params = {"select": "*", "order": "rating.desc"}
        if hospital:
            params["hospital"] = f"ilike.*{hospital}*"
        async with httpx.AsyncClient(timeout=10, trust_env=False) as client:
            response = await client.get(
                f"{self.url}/rest/v1/visitors",
                headers=self._headers(),
                params=params,
            )
            response.raise_for_status()
            return response.json()

    async def list_visit_requests(self) -> list[dict]:
        if not self.demo_mode and not self.uses_supabase:
            raise httpx.HTTPError("Missing Supabase settings")
        if self.demo_mode:
            return self.demo_requests

        async with httpx.AsyncClient(timeout=10, trust_env=False) as client:
            response = await client.get(
                f"{self.url}/rest/v1/visit_requests",
                headers=self._headers(),
                params={"select": "*", "order": "created_at.desc"},
            )
            response.raise_for_status()
            return response.json()

    async def create_visit_request(self, request: VisitRequestCreate) -> dict:
        payload = request.model_dump(mode="json")
        payload["status"] = "pending"

        if not self.demo_mode and not self.uses_supabase:
            raise httpx.HTTPError("Missing Supabase settings")
        if self.demo_mode:
            payload["id"] = str(uuid4())
            self.demo_requests.insert(0, payload)
            return payload

        async with httpx.AsyncClient(timeout=10, trust_env=False) as client:
            response = await client.post(
                f"{self.url}/rest/v1/visit_requests",
                headers=self._headers("return=representation"),
                json=payload,
            )
            response.raise_for_status()
            return response.json()[0]
