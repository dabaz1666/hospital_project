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
        self.demo_profiles: dict[tuple[str, str], dict] = {}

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

    async def account_profile(self, owner: str, kind: str, details: dict | None = None) -> dict:
        empty = {"details": None, "review_required": False}
        if self.demo_mode:
            key = (owner, kind)
            row = self.demo_profiles.get(key, empty)
            if details is not None:
                previous = row["details"]
                changed = kind == "visitor" and previous is not None and any(
                    previous[field] != details[field] for field in ("age", "gender")
                )
                row = {"details": details, "review_required": row["review_required"] or changed}
                self.demo_profiles[key] = row
            return row

        if not self.uses_supabase:
            raise httpx.HTTPError("Missing Supabase settings")
        url = f"{self.url}/rest/v1/account_profiles"
        params = {"select": "details,review_required"}
        async with httpx.AsyncClient(timeout=10, trust_env=False) as client:
            if details is None:
                result = await client.get(url, headers=self._headers(), params={
                    **params, "owner_id": f"eq.{owner}", "kind": f"eq.{kind}",
                })
            else:
                result = await client.post(
                    url, params={**params, "on_conflict": "owner_id,kind"},
                    headers=self._headers("resolution=merge-duplicates,return=representation"),
                    json={"owner_id": owner, "kind": kind, "details": details},
                )
            result.raise_for_status()
            rows = result.json()
            if not rows and details is not None:
                raise httpx.HTTPError("No saved profile returned")
            return rows[0] if rows else empty
