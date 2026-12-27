from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response

from .auth import current_user
from .profiles import PatientDetails
from .schemas import VisitRequestCreate, VisitSummary


def private_response(response: Response):
    response.headers["Cache-Control"] = "private, no-store"


router = APIRouter(prefix="/api/visit-requests", dependencies=[Depends(private_response)])


def authorize(*roles):
    async def access(request: Request, user=Depends(current_user)):
        if user["role"] not in roles:
            raise HTTPException(403, "אין הרשאה לפעולה זו.")
        return request.app.state.repository, user
    return access


async def execute(operation):
    try:
        result = await operation
    except httpx.HTTPError:
        raise HTTPException(502, "שירות הביקורים אינו זמין.") from None
    if result is None:
        raise HTTPException(404, "הביקור אינו זמין.")
    return result


@router.get("", response_model=list[VisitSummary])
async def schedule(account=Depends(authorize("admin"))):
    repo, _ = account
    return await execute(repo.list_visit_requests())


@router.get("/mine", response_model=list[VisitSummary])
async def mine(account=Depends(authorize("visitor", "patient"))):
    repo, user = account
    return await execute(repo.list_visit_requests(user))


@router.post("", response_model=VisitSummary, status_code=201)
async def create(data: VisitRequestCreate, account=Depends(authorize("patient"))):
    repo, user = account
    return await execute(repo.create_visit_request(data, user["id"]))


@router.post("/{visit_id}/confirm")
async def confirm(visit_id: UUID, account=Depends(authorize("admin"))):
    repo, _ = account
    await execute(repo.confirm_visit(str(visit_id)))
    return {"status": "confirmed"}


@router.post("/{visit_id}/cancel")
async def cancel(visit_id: UUID, account=Depends(authorize("admin", "patient"))):
    repo, user = account
    owner = user["id"] if user["role"] == "patient" else None
    await execute(repo.cancel_visit(str(visit_id), owner))
    return {"status": "cancelled"}


@router.get("/{visit_id}/patient", response_model=PatientDetails)
async def patient(visit_id: UUID, account=Depends(authorize("visitor"))):
    repo, user = account
    return await execute(repo.visit_patient(str(visit_id), user["id"]))

@router.post("/{visit_id}/complete")
async def complete(visit_id: UUID, account=Depends(authorize("admin"))):
    repo, _ = account
    await execute(repo.complete_visit(str(visit_id)))
    return {"status": "completed"}
