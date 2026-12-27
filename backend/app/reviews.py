"""Authenticated reviews. No patient details or account identifiers are returned."""
from datetime import datetime, timezone
from typing import Annotated, Literal
from uuid import UUID, uuid4

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, field_validator

from .repository import SAMPLE_VISITORS, active
from .visits import authorize, private_response

router = APIRouter(prefix="/api/reviews", dependencies=[Depends(private_response)])
ReviewSort = Literal["newest", "oldest", "rating_high", "rating_low"]


class ReviewCreate(BaseModel):
    model_config = {"extra": "forbid"}
    rating: Annotated[int, Field(strict=True, ge=1, le=5)]
    comment: Annotated[str, Field(max_length=1000)] = ""

    @field_validator("comment")
    @classmethod
    def trim(cls, value):
        return value.strip()


class Review(BaseModel):
    id: UUID
    rating: int
    comment: str
    created_at: datetime


class VisitorReviews(BaseModel):
    visitor_id: UUID
    name: str
    average_rating: float | None
    review_count: int
    reviews: list[Review]


class ReviewableVisit(BaseModel):
    id: UUID
    visitor_id: UUID
    visitor_name: str
    visit_date: str
    start_time: str
    reviewed: bool


async def rpc(repo, function, data):
    try:
        return await repo._visit_api("POST", "rpc/" + function, data=data)
    except (httpx.HTTPError, ValueError):
        raise HTTPException(502, "שירות הביקורות אינו זמין כרגע.") from None


def demo_profile(repo, visitor, sort):
    reviews = [r for r in repo.demo_reviews.values() if r["visitor_id"] == visitor["id"]]
    # Stable date order for equal ratings.
    reviews = sorted(reviews, key=lambda r: (r["created_at"], r["id"]), reverse=sort != "oldest")
    if sort.startswith("rating"):
        reviews.sort(key=lambda r: r["rating"], reverse=sort == "rating_high")
    return dict(visitor_id=visitor["id"], name=visitor["name"],
                average_rating=round(sum(r["rating"] for r in reviews) / len(reviews), 2) if reviews else None,
                review_count=len(reviews), reviews=reviews)


@router.get("/visits", response_model=list[ReviewableVisit])
async def reviewable_visits(account=Depends(authorize("patient"))):
    repo, user = account
    if repo.demo_mode:
        with repo.demo_lock:
            names = {v["id"]: v["name"] for v in SAMPLE_VISITORS}
            return [dict(id=r["id"], visitor_id=r["visitor_id"],
                         visitor_name=names.get(r["visitor_id"], "מבקר"),
                         visit_date=r["visit_date"], start_time=r["start_time"],
                         reviewed=r["id"] in repo.demo_reviews)
                    for r in repo.demo_requests if r["patient_id"] == user["id"]
                    and r["status"] == "completed" and not active(r)]
    return await rpc(repo, "reviewable_visits", {"reviewer": user["id"]})


@router.post("/visits/{visit_id}", response_model=Review, status_code=201)
async def create_review(visit_id: UUID, data: ReviewCreate, account=Depends(authorize("patient"))):
    repo, user = account
    visit = str(visit_id)
    if repo.demo_mode:
        with repo.demo_lock:
            row = repo._demo_visit(visit)
            if not row or row["patient_id"] != user["id"] or row["status"] != "completed" or active(row):
                raise HTTPException(404, "הביקור אינו זמין לדירוג.")
            if visit in repo.demo_reviews:
                raise HTTPException(409, "כבר נכתבה ביקורת על הביקור הזה.")
            result = dict(id=str(uuid4()), visitor_id=row["visitor_id"], rating=data.rating,
                          comment=data.comment, created_at=datetime.now(timezone.utc).isoformat())
            repo.demo_reviews[visit] = result
            return result
    result = await rpc(repo, "submit_visit_review",
                       dict(visit=visit, reviewer=user["id"], stars=data.rating, review_text=data.comment))
    if result.get("status") == "duplicate":
        raise HTTPException(409, "כבר נכתבה ביקורת על הביקור הזה.")
    if result.get("status") != "created":
        raise HTTPException(404, "הביקור אינו זמין לדירוג.")
    return result["review"]


@router.get("/mine", response_model=VisitorReviews | None)
async def my_reviews(sort: ReviewSort = Query("newest"), account=Depends(authorize("visitor"))):
    repo, user = account
    if repo.demo_mode:
        with repo.demo_lock:
            visitor = next((v for v in SAMPLE_VISITORS if repo.demo_links.get(v["id"]) == user["id"]), None)
            return demo_profile(repo, visitor, sort) if visitor else None
    return await rpc(repo, "visitor_review_profile",
                     dict(visitor=None, owner=user["id"], sort_order=sort))


@router.get("/visitors/{visitor_id}", response_model=VisitorReviews)
async def visitor_reviews(visitor_id: UUID, sort: ReviewSort = Query("newest"),
                          account=Depends(authorize("patient", "admin"))):
    repo, _ = account
    visitor_id = str(visitor_id)
    if repo.demo_mode:
        with repo.demo_lock:
            visitor = next((v for v in SAMPLE_VISITORS if v["id"] == visitor_id and v["verified"]), None)
            result = demo_profile(repo, visitor, sort) if visitor else None
    else:
        result = await rpc(repo, "visitor_review_profile",
                           dict(visitor=visitor_id, owner=None, sort_order=sort))
    if result is None:
        raise HTTPException(404, "פרופיל המבקר אינו זמין.")
    return result
