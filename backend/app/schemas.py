from datetime import date, time
from typing import Annotated

from pydantic import BaseModel, Field


class Visitor(BaseModel):
    id: str
    name: str
    hospital: str
    languages: list[str]
    interests: list[str]
    hourly_rate: int
    rating: float
    verified: bool


class VisitRequestCreate(BaseModel):
    visitor_id: str
    requester_name: Annotated[str, Field(min_length=2, max_length=80)]
    phone: Annotated[str, Field(pattern=r"^[0-9+\- ]{8,18}$")]
    hospital: Annotated[str, Field(min_length=2, max_length=120)]
    visit_date: date
    start_time: time
    duration_hours: Annotated[int, Field(ge=1, le=8)] = 1
    notes: Annotated[str, Field(max_length=500)] = ""


class VisitRequest(VisitRequestCreate):
    id: str
    status: str = "pending"

