from fastapi.exceptions import RequestValidationError
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.responses import JSONResponse
from fastapi import FastAPI, HTTPException, Query
from .auth import router
from .profiles import router as profiles_router
from fastapi.middleware.cors import CORSMiddleware
from httpx import HTTPError

from .repository import Repository, SlotConflict
from .schemas import Visitor
from .visits import router as visits_router


app = FastAPI(title="VisitMe API", version="0.1.0")
repository = Repository()
app.include_router(router)
app.include_router(profiles_router)
app.include_router(visits_router)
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


@app.exception_handler(SlotConflict)
async def conflict(request, exc):
    return JSONResponse(status_code=409, content={"detail": "המבקר כבר הוזמן לשעות אלו."})


@app.exception_handler(RequestValidationError)
async def validation_error(request, exc):
    # Avoid echoing credentials in FastAPI validation responses.
    if request.url.path.startswith(("/api/me/", "/api/visit-requests")):
        return JSONResponse(status_code=422, content={"detail": "בדקו את הערכים שהוזנו בטופס."})
    if request.url.path.endswith(("/login", "/register")):
        return JSONResponse(status_code=422, content={"detail": "בדקו את כתובת המייל והסיסמה. בהרשמה נדרשים לפחות 6 תווים."})
    return await request_validation_exception_handler(request, exc)
