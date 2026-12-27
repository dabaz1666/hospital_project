from typing import Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict

from .auth import current_user

router = APIRouter(prefix="/api/me")
Status = Literal["available", "partial", "unavailable"]


class AvailabilityPayload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, strict=True)

    sunday: Status
    monday: Status
    tuesday: Status
    wednesday: Status
    thursday: Status
    friday: Status
    saturday: Status


def _authorize(request: Request, response: Response, user=Depends(current_user)):
    response.headers["Cache-Control"] = "private, no-store"
    if user["role"] not in ("visitor", "admin"):
        raise HTTPException(403, "אין הרשאה לניהול זמינות.")
    return request.app.state.repository, user["id"]


@router.get("/availability")
async def get_availability(account=Depends(_authorize)):
    repo, owner = account
    try:
        return await repo.get_availability(owner)
    except httpx.HTTPError:
        raise HTTPException(502, "הגישה לזמינות נכשלה. נסו שוב.") from None


@router.put("/availability")
async def update_availability(payload: AvailabilityPayload, account=Depends(_authorize)):
    repo, owner = account
    try:
        return await repo.update_availability(owner, payload.model_dump())
    except httpx.HTTPError:
        raise HTTPException(502, "העדכון לזמינות נכשל. נסו שוב.") from None
