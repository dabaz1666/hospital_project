"""Private customer-service incident reports and persisted escrow release controls."""
from datetime import datetime, timezone
from typing import Annotated, Literal
from uuid import UUID, uuid4

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, StringConstraints

from .repository import SAMPLE_VISITORS
from .visits import authorize, private_response

router = APIRouter(prefix="/api/incidents", dependencies=[Depends(private_response)])
Category = Literal["mismatch", "inappropriate_behavior"]
ReportText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=1000)]
ResolutionText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=500)]


class IncidentCreate(BaseModel):
    model_config = {"extra": "forbid"}
    category: Category
    description: ReportText


class IncidentResolve(BaseModel):
    model_config = {"extra": "forbid"}
    resolution: ResolutionText


class ReportableVisit(BaseModel):
    id: UUID
    visitor_name: str
    visit_date: str
    start_time: str
    status: Literal["confirmed", "completed"]
    has_open_report: bool


class IncidentTicket(BaseModel):
    id: UUID
    visit_id: UUID
    visitor_name: str
    reporter_role: Literal["patient", "visitor"]
    category: Category
    description: str
    status: Literal["open", "resolved"]
    created_at: datetime
    resolved_at: datetime | None
    resolution: str | None
    release_blocked: bool


class IncidentResult(BaseModel):
    ticket_id: UUID
    status: Literal["created", "resolved"]
    release_blocked: bool


async def rpc(repo, function, data, *, expected):
    try:
        result = await repo._visit_api("POST", "rpc/" + function, data=data)
        if not isinstance(result, expected):
            raise ValueError("Unexpected incident response")
        return result
    except (httpx.HTTPError, ValueError):
        raise HTTPException(502, "שירות פניות הלקוחות אינו זמין כרגע.") from None


def eligible(repo, booking, user):
    if not booking or booking["status"] not in ("confirmed", "completed"):
        return False
    if user["role"] == "patient":
        return booking.get("patient_id") == user["id"]
    return (user["role"] == "visitor" and booking.get("approved_account_id") == user["id"]
            and repo.demo_links.get(booking["visitor_id"]) == user["id"])


def visitor_name(booking):
    return next((v["name"] for v in SAMPLE_VISITORS if v["id"] == booking["visitor_id"]), "מבקר")


def demo_public_ticket(repo, ticket):
    return {**ticket, "release_blocked": repo.demo_escrow_holds.get(ticket["visit_id"], False)}


@router.get("/visits", response_model=list[ReportableVisit])
async def visits(account=Depends(authorize("patient", "visitor"))):
    repo, user = account
    if repo.demo_mode:
        with repo.demo_lock:
            return [
                dict(id=r["id"], visitor_name=visitor_name(r), visit_date=r["visit_date"],
                     start_time=r["start_time"], status=r["status"], has_open_report=any(
                         t["visit_id"] == r["id"] and t["reporter_id"] == user["id"] and t["status"] == "open"
                         for t in repo.demo_incidents.values()))
                for r in repo.demo_requests if eligible(repo, r, user)
            ]
    return await rpc(repo, "incident_reportable_visits",
                     {"actor": user["id"], "actor_role": user["role"]}, expected=list)


@router.get("", response_model=list[IncidentTicket])
async def tickets(account=Depends(authorize("patient", "visitor", "admin"))):
    repo, user = account
    if repo.demo_mode:
        with repo.demo_lock:
            result = [demo_public_ticket(repo, t) for t in repo.demo_incidents.values()
                      if user["role"] == "admin" or (
                          t["reporter_id"] == user["id"] and t["reporter_role"] == user["role"])]
            return sorted(result, key=lambda t: (t["status"] == "open", t["created_at"]), reverse=True)
    return await rpc(repo, "incident_tickets", {"actor": user["id"], "actor_role": user["role"]}, expected=list)


@router.post("/visits/{visit_id}", response_model=IncidentResult, status_code=201)
async def submit(visit_id: UUID, data: IncidentCreate, account=Depends(authorize("patient", "visitor"))):
    repo, user = account
    visit = str(visit_id)
    if repo.demo_mode:
        with repo.demo_lock:
            booking = repo._demo_visit(visit)
            if not eligible(repo, booking, user):
                raise HTTPException(404, "הביקור אינו זמין לדיווח.")
            if any(t["visit_id"] == visit and t["reporter_id"] == user["id"] and t["status"] == "open"
                   for t in repo.demo_incidents.values()):
                raise HTTPException(409, "כבר קיימת פנייה פתוחה שלך על ביקור זה.")
            ticket_id = str(uuid4())
            repo.demo_incidents[ticket_id] = dict(
                id=ticket_id, visit_id=visit, visitor_name=visitor_name(booking),
                reporter_id=user["id"], reporter_role=user["role"], category=data.category,
                description=data.description, status="open", created_at=datetime.now(timezone.utc).isoformat(),
                resolved_at=None, resolved_by=None, resolution=None)
            repo.demo_escrow_holds[visit] = True
            return dict(status="created", ticket_id=ticket_id, release_blocked=True)
    result = await rpc(repo, "submit_visit_incident", {
        "visit": visit, "actor": user["id"], "actor_role": user["role"],
        "incident_category": data.category, "incident_description": data.description}, expected=dict)
    if result.get("status") == "duplicate":
        raise HTTPException(409, "כבר קיימת פנייה פתוחה שלך על ביקור זה.")
    if result.get("status") != "created":
        raise HTTPException(404, "הביקור אינו זמין לדיווח.")
    return result


@router.post("/{ticket_id}/resolve", response_model=IncidentResult)
async def resolve(ticket_id: UUID, data: IncidentResolve, account=Depends(authorize("admin"))):
    repo, user = account
    ticket = str(ticket_id)
    if repo.demo_mode:
        with repo.demo_lock:
            row = repo.demo_incidents.get(ticket)
            if row is None:
                raise HTTPException(404, "הפנייה אינה זמינה.")
            if row["status"] != "open":
                raise HTTPException(409, "הפנייה כבר נסגרה.")
            row.update(status="resolved", resolved_at=datetime.now(timezone.utc).isoformat(),
                       resolution=data.resolution, resolved_by=user["id"])
            visit = row["visit_id"]
            blocked = any(t["visit_id"] == visit and t["status"] == "open" for t in repo.demo_incidents.values())
            repo.demo_escrow_holds[visit] = blocked
            return dict(status="resolved", ticket_id=ticket, release_blocked=blocked)
    result = await rpc(repo, "resolve_visit_incident", {
        "ticket": ticket, "staff": user["id"], "decision": data.resolution}, expected=dict)
    if result.get("status") == "already_resolved":
        raise HTTPException(409, "הפנייה כבר נסגרה.")
    if result.get("status") != "resolved":
        raise HTTPException(404, "הפנייה אינה זמינה.")
    return result
