from datetime import date, time
from uuid import UUID
from typing import Annotated, Literal

from pydantic import BaseModel, EmailStr, Field, SecretStr, field_validator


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
    model_config = {"extra": "forbid"}
    visitor_id: UUID
    requester_name: Annotated[str, Field(min_length=2, max_length=80)]
    phone: Annotated[str, Field(pattern=r"^[0-9+\- ]{8,18}$")]
    hospital: Annotated[str, Field(min_length=2, max_length=120)]
    visit_date: date
    start_time: time
    duration_hours: Annotated[int, Field(ge=1, le=8)] = 1
    notes: Annotated[str, Field(max_length=500)] = ""

    @field_validator("start_time")
    @classmethod
    def local_time(cls, value):
        if value.tzinfo is not None:
            raise ValueError("Use hospital local time")
        return value


class VisitSummary(BaseModel):
    id: UUID
    visitor_id: UUID
    visit_date: date
    start_time: time
    duration_hours: int
    status: str


class LoginPayload(BaseModel):
    email: EmailStr
    password: SecretStr = Field(min_length=1, max_length=256)


class RegisterPayload(LoginPayload):
    password: SecretStr = Field(min_length=6, max_length=256)
    full_name: str = Field(pattern=r"\S", max_length=100)
    role: Literal["visitor", "patient"] = "visitor"
