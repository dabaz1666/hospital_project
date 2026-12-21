import os
import secrets
from time import monotonic

import httpx
from fastapi import APIRouter, HTTPException, Request, Response

from . import demo_auth
from .schemas import LoginPayload, RegisterPayload

router = APIRouter()
COOKIE = "visitme_access"
sessions = {}
INVALID = "כתובת האימייל או הסיסמה שגויות."


async def auth_request(repo, method, path, token=None, payload=None):
    if not repo.uses_supabase:
        raise HTTPException(503, "חסרות הגדרות Supabase.")
    headers = {"apikey": repo.key}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    try:
        async with httpx.AsyncClient(timeout=10, trust_env=False) as client:
            result = await client.request(method, f"{repo.url}/auth/v1/{path}",
                                          headers=headers, json=payload)
        if result.status_code == 429:
            raise HTTPException(429, "יותר מדי ניסיונות. נסו שוב מאוחר יותר.")
        if result.status_code in (400, 401, 403, 422):
            if path == "signup":
                raise HTTPException(400, "ההרשמה נכשלה. בדקו את הפרטים או נסו להתחבר.")
            if result.json().get("error_code") == "email_not_confirmed":
                raise HTTPException(403, "יש לאשר את כתובת האימייל לפני ההתחברות.")
            raise HTTPException(401, INVALID)
        result.raise_for_status()
        return result.json() if result.content else {}
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(502, "שירות ההתחברות אינו זמין כרגע.") from exc


def profile(user):
    metadata = user.get("user_metadata") or {}
    role = (user.get("app_metadata") or {}).get("role") or metadata.get("role")
    if role == "admin" and (user.get("app_metadata") or {}).get("role") != "admin":
        raise HTTPException(403, "תפקיד לא מורשה.")
    if role not in ("patient", "visitor", "admin"):
        raise HTTPException(403, "לא הוגדר תפקיד לחשבון.")
    return dict(id=user["id"], email=user["email"], role=role,
                full_name=metadata.get("full_name") or user["email"])


def signed_in(response, user, token, ttl):
    response.set_cookie(COOKIE, token, max_age=ttl, httponly=True, samesite="lax",
                        secure=os.getenv("COOKIE_SECURE", "false").lower() == "true")
    return {"user": user}


async def current_user(request: Request):
    token = request.cookies.get(COOKIE)
    if not token:
        raise HTTPException(401, "יש להתחבר מחדש.")
    repo = request.app.state.repository
    if repo.demo_mode:
        user, expires = sessions.get(token, (None, 0))
        if expires <= monotonic():
            sessions.pop(token, None)
            raise HTTPException(401, "יש להתחבר מחדש.")
        return user
    return profile(await auth_request(repo, "GET", "user", token))


@router.post("/register", status_code=201, include_in_schema=False)
@router.post("/api/auth/register", status_code=201)
async def register(payload: RegisterPayload, request: Request, response: Response):
    repo = request.app.state.repository
    password = payload.password.get_secret_value()
    if repo.demo_mode:
        if demo_auth.get_user_by_email(payload.email):
            raise HTTPException(409, "כתובת האימייל כבר רשומה.")
        user = demo_auth.create_user(payload.email, password, payload.full_name, payload.role)
        return demo_login(response, user)
    data = payload.model_dump(exclude={"email", "password"}, exclude_none=True)
    data["full_name"] = data["full_name"].strip()
    result = await auth_request(repo, "POST", "signup", payload={
        "email": payload.email, "password": password, "data": data,
    })
    if not result.get("access_token"):
        return {"confirmation_required": True}
    return signed_in(response, profile(result["user"]), result["access_token"], result["expires_in"])


def demo_login(response, user):
    token = secrets.token_urlsafe(32)
    sessions[token] = (user, monotonic() + 3600)
    return signed_in(response, user, token, 3600)


@router.post("/login", include_in_schema=False)
@router.post("/api/auth/login")
async def login(payload: LoginPayload, request: Request, response: Response):
    repo = request.app.state.repository
    password = payload.password.get_secret_value()
    if repo.demo_mode:
        user = demo_auth.authenticate_user(payload.email, password)
        if not user:
            raise HTTPException(401, INVALID)
        return demo_login(response, user)
    result = await auth_request(repo, "POST", "token?grant_type=password",
                                payload={"email": payload.email, "password": password})
    return signed_in(response, profile(result["user"]), result["access_token"], result["expires_in"])


@router.get("/api/auth/session")
async def session(request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    if not request.cookies.get(COOKIE):
        return {"user": None}
    return {"user": await current_user(request)}


@router.post("/api/auth/logout")
async def logout(request: Request, response: Response):
    token = request.cookies.get(COOKIE)
    repo = request.app.state.repository
    response.delete_cookie(COOKIE)
    if repo.demo_mode:
        sessions.pop(token, None)
    elif token:
        try:
            await auth_request(repo, "POST", "logout?scope=local", token)
        except HTTPException:
            return {"revoked": False}
    return {"revoked": True}
