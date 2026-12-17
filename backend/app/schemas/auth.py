from typing import Annotated

from pydantic import AfterValidator, BaseModel, EmailStr, Field

from app.core.security import validate_password
from app.schemas.user import UserOut

Password = Annotated[str, Field(min_length=8, max_length=128), AfterValidator(validate_password)]


class RegisterIn(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    email: EmailStr
    password: Password


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class RefreshIn(BaseModel):
    refresh_token: str


class TokenOut(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserOut
