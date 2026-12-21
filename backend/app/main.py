from fastapi.exceptions import RequestValidationError
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.responses import JSONResponse
from fastapi import Depends, FastAPI, HTTPException, Query
from .auth import router, current_user
from .profiles import router as profiles_router
from fastapi.middleware.cors import CORSMiddleware
from httpx import HTTPError

from .repository import Repository
from .schemas import VisitRequest, VisitRequestCreate, Visitor


app = FastAPI(title="VisitMe API", version="0.1.0")
repository = Repository()
app.include_router(router)
app.include_router(profiles_router)
app.state.repository = repository

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT"],
    allow_headers=["*"],
)


@app.get("/health")
@app.get("/api/health")
async def health() -> dict[str, str]:
    if not repository.demo_mode and not repository.uses_supabase:
        raise HTTPException(503, "Missing Supabase settings")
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
async def visit_requests(user=Depends(current_user)):
    if user["role"] != "admin":
        raise HTTPException(403, "Admin access required")
    try:
        return await repository.list_visit_requests()
    except HTTPError as error:
        raise HTTPException(status_code=502, detail="Database request failed") from error


@app.post("/api/visit-requests", response_model=VisitRequest, status_code=201)
async def create_visit_request(request: VisitRequestCreate, user=Depends(current_user)):
    try:
        return await repository.create_visit_request(request)
    except HTTPError as error:
        raise HTTPException(status_code=502, detail="Database request failed") from error


@app.exception_handler(RequestValidationError)
async def validation_error(request, exc):
    # Avoid echoing credentials in FastAPI validation responses.
    if request.url.path.startswith("/api/me/"):
        return JSONResponse(status_code=422, content={"detail": "בדקו את הערכים שהוזנו בטופס."})
    if request.url.path.endswith(("/login", "/register")):
        return JSONResponse(status_code=422, content={"detail": "בדקו את כתובת המייל והסיסמה. בהרשמה נדרשים לפחות 6 תווים."})
    return await request_validation_exception_handler(request, exc)
