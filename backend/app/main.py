from datetime import datetime, timezone
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Query, Request, Response, status
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from httpx import HTTPError
from pydantic import BaseModel, Field

from .auth import current_user, router
from .availability import router as availability_router
from .incidents import router as incidents_router
from .profiles import router as profiles_router
from .repository import Repository, SlotConflict
from .reviews import router as reviews_router
from .schemas import Visitor
from .visits import router as visits_router

app = FastAPI(title="VisitMe API", version="0.1.0")
repository = Repository()
app.include_router(router)
app.include_router(availability_router)
app.include_router(profiles_router)
app.include_router(visits_router)
app.include_router(reviews_router)
app.include_router(incidents_router)
app.state.repository = repository

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT"],
    allow_headers=["*"],
)


class ChatMessageCreate(BaseModel):
    content: str = Field(..., min_length=1, max_length=2000)
    sender_id: str | None = None


chat_router = APIRouter(prefix="/api", tags=["chat"])
_MEMORY_MESSAGES: dict[str, list[dict]] = {}


def _get_messages_store(request: Request, visit_request_id: str) -> list[dict]:
    repo = getattr(request.app.state, "repository", None)
    if repo is not None:
        if not hasattr(repo, "chat_messages"):
            repo.chat_messages = {}
        return repo.chat_messages.setdefault(visit_request_id, [])
    return _MEMORY_MESSAGES.setdefault(visit_request_id, [])


@chat_router.get("/visits/{visit_request_id}/messages")
async def list_chat_messages(
    visit_request_id: str,
    request: Request,
    user=Depends(current_user),
):
    store = _get_messages_store(request, visit_request_id)
    return sorted(store, key=lambda m: m.get("created_at", ""))


@chat_router.post(
    "/visits/{visit_request_id}/messages",
    status_code=status.HTTP_201_CREATED,
)
async def create_chat_message(
    visit_request_id: str,
    payload: ChatMessageCreate,
    request: Request,
    user=Depends(current_user),
):
    cleaned_content = payload.content.strip()
    if not cleaned_content:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="תוכן ההודעה אינו יכול להיות ריק.",
        )

    sender = (
        payload.sender_id
        or (user.get("id") if isinstance(user, dict) else getattr(user, "id", None))
        or (user.get("email") if isinstance(user, dict) else getattr(user, "email", None))
        or "user"
    )

    message = {
        "id": str(uuid4()),
        "visit_request_id": visit_request_id,
        "sender_id": str(sender),
        "content": cleaned_content,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }

    store = _get_messages_store(request, visit_request_id)
    store.append(message)
    return message


app.include_router(chat_router)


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
async def visitors(
    response: Response,
    hospital: str | None = Query(default=None, max_length=120),
    language: str | None = Query(default=None, max_length=50),
    interest: str | None = Query(default=None, max_length=100),
    max_rate: int | None = Query(default=None, ge=0, le=1000),
    min_rating: float | None = Query(default=None, ge=0, le=5),
    sort: Literal["rating_desc", "rate_asc", "rate_desc"] = Query(default="rating_desc"),
    user=Depends(current_user),
):
    private_headers = {"Cache-Control": "private, no-store"}
    response.headers.update(private_headers)
    if user["role"] not in ("patient", "admin"):
        raise HTTPException(
            status_code=403,
            detail="אין הרשאה לצפות ברשימת המבקרים.",
            headers=private_headers,
        )
    try:
        return await repository.list_visitors(
            hospital,
            language=language,
            interest=interest,
            max_rate=max_rate,
            min_rating=min_rating,
            sort=sort,
        )
    except (HTTPError, ValueError):
        raise HTTPException(
            status_code=502,
            detail="שירות המבקרים אינו זמין.",
            headers=private_headers,
        ) from None


@app.exception_handler(SlotConflict)
async def conflict(request, exc):
    return JSONResponse(status_code=409, content={"detail": "המבקר כבר הוזמן לשעות אלו."})


@app.exception_handler(RequestValidationError)
async def validation_error(request, exc):
    # Avoid echoing credentials in FastAPI validation responses.
    if request.url.path.startswith(("/api/me/", "/api/visit-requests", "/api/reviews", "/api/incidents")):
        return JSONResponse(status_code=422, content={"detail": "בדקו את הערכים שהוזנו בטופס."})
    if request.url.path.endswith(("/login", "/register")):
        return JSONResponse(status_code=422, content={"detail": "בדקו את כתובת המייל והסיסמה. בהרשמה נדרשים לפחות 6 תווים."})
    return await request_validation_exception_handler(request, exc)