from datetime import datetime, timedelta
from threading import Lock
from zoneinfo import ZoneInfo
import os
from uuid import uuid4

import httpx

from .schemas import VisitRequestCreate


SUMMARY = "id,visitor_id,visit_date,start_time,duration_hours,status"
PUBLIC_VISITOR_FIELDS = (
    "id",
    "name",
    "hospital",
    "languages",
    "interests",
    "hourly_rate",
    "rating",
    "verified",
)
VISITOR_SELECT = ",".join(PUBLIC_VISITOR_FIELDS)
FILTER_DELIMITERS = str.maketrans("", "", "*%,(){}\"\\")
SORT_ORDER = {
    "rating_desc": "rating.desc",
    "rate_asc": "hourly_rate.asc,rating.desc",
    "rate_desc": "hourly_rate.desc,rating.desc",
}


def _clean_term(value: str | None) -> tuple[str, str]:
    raw = (value or "").strip()
    safe = raw.translate(FILTER_DELIMITERS).strip()
    return raw, safe


def _sort_visitors(visitors: list[dict], sort: str) -> list[dict]:
    if sort == "rate_asc":
        return sorted(visitors, key=lambda v: (v["hourly_rate"], -v["rating"]))
    if sort == "rate_desc":
        return sorted(visitors, key=lambda v: (-v["hourly_rate"], -v["rating"]))
    return sorted(visitors, key=lambda v: -v["rating"])


def _public_visitors(rows: object) -> list[dict]:
    if not isinstance(rows, list):
        raise httpx.HTTPError("Unexpected visitors response")
    result = []
    for row in rows:
        if not isinstance(row, dict) or row.get("verified") is not True:
            continue
        if not all(field in row for field in PUBLIC_VISITOR_FIELDS):
            continue
        result.append({field: row[field] for field in PUBLIC_VISITOR_FIELDS})
    return result


class SlotConflict(Exception):
    pass


def interval(row):
    start = datetime.fromisoformat(row["visit_date"] + "T" + row["start_time"])
    return start, start + timedelta(hours=row["duration_hours"])


def active(row):
    return interval(row)[1] > datetime.now(ZoneInfo("Asia/Jerusalem")).replace(tzinfo=None)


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
        self.demo_episodes = {}
        self.demo_links = {}
        self.demo_lock = Lock()
        self.demo_requests: list[dict] = []
        self.demo_reviews: dict[str, dict] = {}
        self.demo_incidents: dict[str, dict] = {}
        self.demo_escrow_holds: dict[str, bool] = {}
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

    async def list_visitors(
        self,
        hospital: str | None = None,
        *,
        language: str | None = None,
        interest: str | None = None,
        max_rate: int | None = None,
        min_rating: float | None = None,
        sort: str = "rating_desc",
    ) -> list[dict]:
        if not self.demo_mode and not self.uses_supabase:
            raise httpx.HTTPError("Missing Supabase settings")
        raw_hospital, safe_hospital = _clean_term(hospital)
        raw_language, safe_language = _clean_term(language)
        raw_interest, safe_interest = _clean_term(interest)
        if (raw_hospital and not safe_hospital) or (raw_language and not safe_language) or (raw_interest and not safe_interest):
            return []
        order = SORT_ORDER.get(sort, SORT_ORDER["rating_desc"])

        if self.demo_mode:
            with self.demo_lock:
                visitors = _public_visitors(SAMPLE_VISITORS)
                for visitor in visitors:
                    ratings = [r["rating"] for r in self.demo_reviews.values() if r["visitor_id"] == visitor["id"]]
                    if ratings:
                        visitor["rating"] = round(sum(ratings) / len(ratings), 1)
            if safe_hospital:
                needle = safe_hospital.lower()
                visitors = [item for item in visitors if needle in item["hospital"].lower()]
            if safe_language:
                lang_needle = safe_language.lower()
                visitors = [
                    item for item in visitors
                    if any(lang_needle == lang.lower() for lang in item["languages"])
                ]
            if max_rate is not None:
                visitors = [item for item in visitors if item["hourly_rate"] <= max_rate]
            if min_rating is not None:
                visitors = [item for item in visitors if item["rating"] >= min_rating]
            if safe_interest:
                interest_needle = safe_interest.lower()
                visitors = [
                    item for item in visitors
                    if any(interest_needle in tag.lower() for tag in item["interests"])
                ]
            return _sort_visitors(visitors, sort)

        params = {
            "select": VISITOR_SELECT,
            "verified": "eq.true",
            "order": order,
        }
        if safe_hospital:
            params["hospital"] = f"ilike.*{safe_hospital}*"
        if safe_language:
            params["languages"] = f'cs.{{"{safe_language}"}}'
        if max_rate is not None:
            params["hourly_rate"] = f"lte.{max_rate}"
        if min_rating is not None:
            params["rating"] = f"gte.{min_rating}"
        async with httpx.AsyncClient(timeout=10, trust_env=False) as client:
            response = await client.get(
                f"{self.url}/rest/v1/visitors",
                headers=self._headers(),
                params=params,
            )
            response.raise_for_status()
            visitors = _public_visitors(response.json())
        if safe_interest:
            interest_needle = safe_interest.lower()
            visitors = [
                item for item in visitors
                if any(interest_needle in str(tag).lower() for tag in item["interests"])
            ]
        return visitors

    async def _visit_api(self, method, path="visit_requests", *, params=None, data=None, prefer=None):
        if not self.uses_supabase:
            raise httpx.HTTPError("Missing Supabase settings")
        async with httpx.AsyncClient(timeout=10, trust_env=False) as client:
            result = await client.request(method, f"{self.url}/rest/v1/{path}",
                                          headers=self._headers(prefer), params=params, json=data)
            if result.status_code in (400, 409):
                code = result.json().get("code")
                if code == "23P01":
                    raise SlotConflict
                if code == "23503":
                    return []
            result.raise_for_status()
            return result.json()

    async def list_visit_requests(self, user=None):
        filters = {}
        if user:
            if user["role"] == "patient":
                filters["patient_id"] = user["id"]
            else:
                filters.update(approved_account_id=user["id"], status="confirmed")
        if self.demo_mode:
            return [r for r in self.demo_requests if all(r.get(k) == v for k, v in filters.items())]
        return await self._visit_api("GET", params={
            "select": SUMMARY, "order": "created_at.desc",
            **{k: f"eq.{v}" for k, v in filters.items()},
        })

    async def create_visit_request(self, request: VisitRequestCreate, owner: str):
        row = dict(request.model_dump(mode="json"), patient_id=owner, status="pending")
        if self.demo_mode:
            if not any(v["id"] == row["visitor_id"] for v in SAMPLE_VISITORS):
                return None
            start, end = interval(row)
            with self.demo_lock:
                for other in self.demo_requests:
                    if other["visitor_id"] == row["visitor_id"] and other["status"] in ("pending", "confirmed"):
                        left, right = interval(other)
                        if start < right and left < end:
                            raise SlotConflict
                profile = self.demo_profiles.get((owner, "patient"), {}).get("details")
                if profile and profile["hospital"] == row["hospital"]:
                    row["episode_id"] = self.demo_episodes[owner]
                row["id"] = str(uuid4())
                self.demo_requests.insert(0, row)
                return row
        rows = await self._visit_api("POST", data=row, params={"select": SUMMARY},
                                     prefer="return=representation")
        return rows[0] if rows else None

    def _demo_visit(self, visit):
        return next((r for r in self.demo_requests if r["id"] == visit), None)

    def _same_episode(self, row):
        return bool(row.get("episode_id") and row["episode_id"] == self.demo_episodes.get(row["patient_id"]))

    async def confirm_visit(self, visit):
        if self.demo_mode:
            with self.demo_lock:
                row = self._demo_visit(visit)
                if row and row["status"] == "pending" and active(row):
                    account = self.demo_links.get(row["visitor_id"])
                    if account and account != row["patient_id"] and self._same_episode(row):
                        row.update(status="confirmed", approved_account_id=account)
                        return visit
                return None
        rows = await self._visit_api("POST", "rpc/confirm_visit", data={"visit": visit})
        return rows[0] if rows else None

    async def complete_visit(self, visit):
        if self.demo_mode:
            with self.demo_lock:
                row = self._demo_visit(visit)
                if row and row["status"] == "confirmed" and not active(row):
                    row["status"] = "completed"
                    return visit
                return None
        rows = await self._visit_api("POST", "rpc/complete_visit", data={"visit": visit})
        return rows[0] if rows else None

    async def can_release_visit_escrow(self, visit: str) -> bool:
        """Release prerequisite only; no provider or transfer exists yet.

        A future payment writer must lock the booking and check the database gate
        in its own transaction. False or a database error must never release funds.
        """
        if self.demo_mode:
            with self.demo_lock:
                row = self._demo_visit(visit)
                return bool(row and row["status"] == "completed" and not active(row)
                            and not self.demo_escrow_holds.get(visit, False)
                            and not any(t["visit_id"] == visit and t["status"] == "open"
                                        for t in self.demo_incidents.values()))
        result = await self._visit_api("POST", "rpc/can_release_visit_escrow", data={"visit": visit})
        return result is True

    async def cancel_visit(self, visit, owner):
        if self.demo_mode:
            with self.demo_lock:
                row = self._demo_visit(visit)
                if row and row["status"] in ("pending", "confirmed") and (owner is None or row["patient_id"] == owner):
                    row["status"] = "cancelled"
                    return visit
                return None
        params = {"id": f"eq.{visit}", "status": "in.(pending,confirmed)", "select": "id"}
        if owner is not None:
            params["patient_id"] = f"eq.{owner}"
        rows = await self._visit_api("PATCH", params=params, data={"status": "cancelled"},
                                     prefer="return=representation")
        return rows[0] if rows else None

    async def visit_patient(self, visit, viewer):
        if self.demo_mode:
            with self.demo_lock:
                row = self._demo_visit(visit)
                if (row and row["status"] == "confirmed" and active(row)
                        and row.get("approved_account_id") == viewer == self.demo_links.get(row["visitor_id"])):
                    details = self.demo_profiles.get((row["patient_id"], "patient"), {}).get("details")
                    if details and self._same_episode(row) and details["hospital"] == row["hospital"]:
                        return details
                return None
        rows = await self._visit_api("POST", "rpc/visit_patient", data={"visit": visit, "viewer": viewer})
        return rows[0] if rows else None


    _DEFAULT_AVAILABILITY = {
        "sunday": "unavailable",
        "monday": "unavailable",
        "tuesday": "unavailable",
        "wednesday": "unavailable",
        "thursday": "unavailable",
        "friday": "unavailable",
        "saturday": "unavailable",
    }

    async def get_availability(self, owner: str) -> dict[str, str]:
        profile = await self.account_profile(owner, "visitor")
        details = profile.get("details") or {}
        saved = details.get("availability")
        return {**self._DEFAULT_AVAILABILITY, **(saved if isinstance(saved, dict) else {})}

    async def update_availability(self, owner: str, availability: dict[str, str]) -> dict[str, str]:
        profile = await self.account_profile(owner, "visitor")
        details = dict(profile.get("details") or {})
        details["availability"] = dict(availability)
        if not details:
            return dict(availability)
        saved = await self.account_profile(owner, "visitor", details)
        result = (saved.get("details") or {}).get("availability")
        return dict(result) if isinstance(result, dict) else dict(availability)

    async def account_profile(self, owner: str, kind: str, details: dict | None = None) -> dict:
        empty = {"details": None, "review_required": False}
        if self.demo_mode:
            with self.demo_lock:
                key = (owner, kind)
                row = self.demo_profiles.get(key, empty)
                if details is not None:
                    previous = row["details"]
                    if kind == "patient" and (not previous or any(
                        previous.get(field) != details.get(field) for field in ("patientName", "hospital")
                    )):
                        self.demo_episodes[owner] = str(uuid4())
                    changed = kind == "visitor" and previous is not None and any(
                        previous.get(field) != details.get(field) for field in ("age", "gender")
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

