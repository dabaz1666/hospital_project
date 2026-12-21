from typing import Annotated, Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from .auth import current_user

router = APIRouter(prefix="/api/me")
Status = Literal["available", "partial", "unavailable"]
Language = Literal["עברית", "אנגלית", "ערבית", "רוסית", "צרפתית"]
Interest = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100, pattern="^[^,]+$")]


class Form(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, strict=True)


class Availability(Form):
    sunday: Status
    monday: Status
    tuesday: Status
    wednesday: Status
    thursday: Status
    friday: Status
    saturday: Status


class VisitorProfile(Form):
    age: int = Field(ge=18, le=100)
    gender: Literal["female", "male", "other", "prefer-not-to-say"]
    languages: list[Language] = Field(min_length=1, max_length=5)
    community: Literal["general", "religious", "haredi", "arab", "other"]
    modestDress: bool
    transport: Literal["car", "public", "walking", "other"]
    interests: list[Interest] = Field(min_length=1, max_length=30)
    hourlyRate: float = Field(ge=0, le=1000)
    availability: Availability


class PatientDetails(Form):
    patientName: str = Field(min_length=2, max_length=80)
    hospital: str = Field(min_length=2, max_length=120)
    department: str = Field(min_length=2, max_length=100)
    room: str = Field(min_length=1, max_length=20)
    preferredLanguage: Literal["hebrew", "english", "arabic", "russian", "french"]


async def access(request: Request, response: Response, user=Depends(current_user)):
    response.headers["Cache-Control"] = "private, no-store"
    kind = request.path_params["kind"]
    if user["role"] not in (kind, "admin"):
        raise HTTPException(403, "אין הרשאה לפרופיל זה.")
    return request.app.state.repository, user["id"]


Kind = Literal["visitor", "patient"]


async def store(account, kind, details=None):
    repo, owner = account
    try:
        return await repo.account_profile(owner, kind, details)
    except httpx.HTTPError:
        raise HTTPException(502, "הגישה לפרופיל נכשלה. נסו שוב.") from None


@router.get("/{kind}")
async def load_profile(kind: Kind, account=Depends(access)):
    return await store(account, kind)


@router.put("/{kind}")
async def save_profile(kind: Kind, data: VisitorProfile | PatientDetails, account=Depends(access)):
    model = VisitorProfile if kind == "visitor" else PatientDetails
    if not isinstance(data, model):
        raise HTTPException(422, "פרטי הטופס אינם תקינים.")
    return await store(account, kind, data.model_dump())
