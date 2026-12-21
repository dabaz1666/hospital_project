from typing import Literal
from pydantic import BaseModel, EmailStr, Field

RoleType = Literal["visitor", "patient", "admin"]


class RegisterPayload(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6)
    full_name: str = Field(min_length=1)
    role: RoleType = "visitor"


class LoginPayload(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1)