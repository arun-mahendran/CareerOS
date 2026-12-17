"""Admin company directory pagination tests against an isolated SQLite database."""
import os

os.environ["DATABASE_URL"] = "sqlite://"
os.environ["JWT_SECRET_KEY"] = "admin-companies-tests-only-not-a-production-secret"

from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.security import get_current_user
from app.models import Company, User
from app.models.user import Role
from app.routers.admin import router as admin_router


@pytest.fixture
def ctx():
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine, tables=[Base.metadata.tables[name] for name in ("users", "companies")])
    with Session(engine, expire_on_commit=False) as db:
        admin = User(email="admin@example.test", password_hash="x", role=Role.ADMIN)
        candidate = User(email="candidate@example.test", password_hash="x")
        db.add_all([admin, candidate])
        db.flush()
        db.add_all([
            Company(slug=f"company-{index:02}", name=f"Company {index:02}", industry="Sector A" if index == 24 else "Sector B")
            for index in range(25)
        ])
        db.commit()

        app = FastAPI()
        app.include_router(admin_router, prefix="/api/v1")
        app.dependency_overrides[get_db] = lambda: db
        yield SimpleNamespace(admin=admin, candidate=candidate, app=app)
    engine.dispose()


def client_as(ctx, user):
    ctx.app.dependency_overrides[get_current_user] = lambda: user
    return TestClient(ctx.app)


def test_admin_companies_pagination_covers_catalog_without_duplicates(ctx):
    client = client_as(ctx, ctx.admin)
    ids = []
    names = []
    for offset in (0, 10, 20):
        response = client.get(f"/api/v1/admin/companies/page?offset={offset}")
        assert response.status_code == 200
        result = response.json()
        assert result["total"] == 25
        assert result["limit"] == 10
        assert len(result["items"]) == (5 if offset == 20 else 10)
        ids.extend(company["id"] for company in result["items"])
        names.extend(company["name"] for company in result["items"])
    assert len(ids) == 25
    assert len(set(ids)) == 25
    assert names == [f"Company {index:02}" for index in range(25)]


def test_admin_companies_search_filters_before_count_and_pagination(ctx):
    client = client_as(ctx, ctx.admin)
    by_name = client.get("/api/v1/admin/companies/page?q=Company%2024")
    assert by_name.status_code == 200
    assert by_name.json()["total"] == 1
    assert by_name.json()["items"][0]["name"] == "Company 24"

    by_industry = client.get("/api/v1/admin/companies/page?q=Sector%20A")
    assert by_industry.status_code == 200
    assert by_industry.json()["total"] == 1

    empty = client.get("/api/v1/admin/companies/page?q=missing")
    assert empty.status_code == 200
    assert empty.json()["total"] == 0
    assert empty.json()["items"] == []

    out_of_range = client.get("/api/v1/admin/companies/page?offset=100")
    assert out_of_range.status_code == 200
    assert out_of_range.json()["total"] == 25
    assert out_of_range.json()["items"] == []


def test_admin_companies_pagination_validates_offset_and_requires_admin(ctx):
    client = client_as(ctx, ctx.admin)
    assert client.get("/api/v1/admin/companies/page?offset=-1").status_code == 422
    assert client_as(ctx, ctx.candidate).get("/api/v1/admin/companies/page").status_code == 403
