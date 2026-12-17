from typing import Literal

from pydantic import BaseModel, Field

from app.schemas import ORM


class CompanyOut(ORM):
    id: str
    slug: str
    name: str
    industry: str | None = None
    headquarters: str | None = None
    size: str | None = None
    description: str | None = None
    website_url: str | None = None
    careers_url: str | None = None
    logo_url: str | None = None
    active_jobs: int = 0
    followed: bool = False


class AdminCompaniesPage(BaseModel):
    items: list[CompanyOut]
    total: int = Field(ge=0)
    limit: Literal[10] = 10
    offset: int = Field(ge=0)


class CompanyIn(BaseModel):
    slug: str
    name: str
    industry: str | None = None
    headquarters: str | None = None
    size: str | None = None
    description: str | None = None
    website_url: str | None = None
    careers_url: str | None = None
    logo_url: str | None = None
