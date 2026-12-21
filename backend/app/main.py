from fastapi import FastAPI, HTTPException, status
from app.repository import authenticate_user, create_user, get_user_by_email
from app.schemas import LoginPayload, RegisterPayload

app = FastAPI(title="VisitMe Auth API")


@app.get("/health")
@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.post("/register", status_code=status.HTTP_201_CREATED)
def register(payload: RegisterPayload):
    if get_user_by_email(payload.email):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="User with this email already exists",
        )
    user = create_user(
        email=payload.email,
        password=payload.password,
        full_name=payload.full_name,
        role=payload.role,
    )
    return {"message": "Register successful", "user": user}


@app.post("/login")
def login(payload: LoginPayload):
    user = authenticate_user(email=payload.email, password=payload.password)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )
    return {"message": "Login successful", "user": user}