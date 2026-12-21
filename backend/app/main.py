from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from httpx import HTTPError

from .repository import Repository
from .schemas import VisitRequest, VisitRequestCreate, Visitor


app = FastAPI(title="VisitMe API", version="0.1.0")
repository = Repository()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {
        "status": "ok",
        "database": "supabase" if repository.uses_supabase else "demo-memory",
    }


@app.get("/api/visitors", response_model=list[Visitor])
async def visitors(hospital: str | None = Query(default=None, max_length=120)):
    try:
        return await repository.list_visitors(hospital)
    except HTTPError as error:
        raise HTTPException(status_code=502, detail="Database request failed") from error


@app.get("/api/visit-requests", response_model=list[VisitRequest])
async def visit_requests():
    try:
        return await repository.list_visit_requests()
    except HTTPError as error:
        raise HTTPException(status_code=502, detail="Database request failed") from error


@app.post("/api/visit-requests", response_model=VisitRequest, status_code=201)
async def create_visit_request(request: VisitRequestCreate):
    try:
        return await repository.create_visit_request(request)
    except HTTPError as error:
        raise HTTPException(status_code=502, detail="Database request failed") from error

from pydantic import BaseModel

class LoginPayload(BaseModel):
    email: str
    password: str
    role: str

class RegisterPayload(BaseModel):
    full_name: str
    email: str
    password: str
    role: str
    department: str | None = None

@app.post("/api/auth/login")
def login(payload: LoginPayload):
    return {"message": "Login successful", "user": payload.dict()}

@app.post("/api/auth/register")
def register(payload: RegisterPayload):
    return {"message": "Register successful", "user": payload.dict()}