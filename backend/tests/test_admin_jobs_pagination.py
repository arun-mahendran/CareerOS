"""Server-side admin job pagination tests on isolated SQLite."""
import os

os.environ["DATABASE_URL"] = "sqlite://"
os.environ["JWT_SECRET_KEY"] = "admin-jobs-tests-only-not-a-production-secret"

from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, func, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.security import get_current_user
from app.models import Company, Job, JobSource, User
from app.models.user import Role
from app.routers.admin import router as admin_router
from app.utils import utcnow

TABLES = ("users", "companies", "job_sources", "jobs", "job_skills", "skills")


@pytest.fixture
def ctx():
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def _fk_on(conn, _):
        cur = conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    Base.metadata.create_all(engine, tables=[Base.metadata.tables[name] for name in TABLES])
    with Session(engine, expire_on_commit=False) as db:
        company = Company(slug="sample", name="Sample Company")
        admin = User(email="admin@example.test", password_hash="x", role=Role.ADMIN)
        candidate = User(email="candidate@example.test", password_hash="x")
        db.add_all([company, admin, candidate])
        db.flush()
        source = JobSource(key="sample-greenhouse", name="Sample · Greenhouse", kind="ATS", provider="greenhouse",
                           board_token="sample", company_id=company.id, enabled=True, status="OK", validated_at=utcnow())
        db.add(source)
        db.flush()
        for index in range(130):
            db.add(Job(
                slug=f"sample-job-{index}", company_id=company.id, source_id=source.id, external_id=str(index),
                title="Needle Role" if index == 121 else f"Role {index}", location="Remote", work_mode="Remote",
                level="Mid", description="Description", official_url=f"https://example.test/{index}",
                apply_url=f"https://example.test/{index}/apply", posted_at=utcnow(),
                status="EXPIRED" if index % 10 == 0 else "ACTIVE",
            ))
        db.commit()

        app = FastAPI()
        app.include_router(admin_router, prefix="/api/v1")
        app.dependency_overrides[get_db] = lambda: db
        yield SimpleNamespace(db=db, admin=admin, candidate=candidate, app=app)
    engine.dispose()


def client_as(ctx, user):
    ctx.app.dependency_overrides[get_current_user] = lambda: user
    return TestClient(ctx.app)


def test_admin_jobs_pages_across_full_catalog_without_duplicates(ctx):
    client = client_as(ctx, ctx.admin)
    first = client.get("/api/v1/admin/jobs")
    assert first.status_code == 200
    assert first.json()["total"] == 130
    assert first.json()["limit"] == 25
    assert len(first.json()["items"]) == 25

    ids = []
    for offset in range(0, first.json()["total"], 25):
        response = client.get(f"/api/v1/admin/jobs?limit=25&offset={offset}")
        assert response.status_code == 200, response.text
        ids.extend(item["id"] for item in response.json()["items"])
    assert len(ids) == 130
    assert len(set(ids)) == 130
    out_of_range = client.get("/api/v1/admin/jobs?limit=25&offset=1000")
    assert out_of_range.status_code == 200
    assert out_of_range.json()["total"] == 130
    assert out_of_range.json()["items"] == []


def test_admin_job_and_source_lists_use_bounded_selects(ctx):
    client = client_as(ctx, ctx.admin)
    statements = []
    listener = lambda _conn, _cursor, statement, _params, _context, _many: statements.append(statement.lower())
    event.listen(ctx.db.get_bind(), "before_cursor_execute", listener)
    try:
        jobs_page = client.get("/api/v1/admin/jobs?limit=25&offset=0")
        job_selects = [sql for sql in statements if "from jobs" in sql]
        assert jobs_page.status_code == 200 and len(jobs_page.json()["items"]) == 25
        assert len(job_selects) == 2, statements  # bounded count plus one 25-row page
        page_sql = next(sql for sql in job_selects if "limit" in sql)
        assert "jobs.description" not in page_sql and "jobs.requirements" not in page_sql

        statements.clear()
        ctx.db.expunge_all()
        source_rows = ctx.db.scalars(select(JobSource).order_by(JobSource.name)).all()
        for source in source_rows:
            ctx.db.scalar(select(func.count()).select_from(Job).where(Job.source_id == source.id, Job.status == "ACTIVE"))
            _ = source.company.name if source.company else None
        legacy_source_selects = sum(sql.lstrip().startswith("select") for sql in statements)
        statements.clear()
        sources = client.get("/api/v1/admin/job-sources")
        assert sources.status_code == 200 and sources.json()[0]["job_count"] == 117
        source_selects = [sql for sql in statements if sql.lstrip().startswith("select")]
        assert legacy_source_selects == 3 and len(source_selects) == 1
    finally:
        event.remove(ctx.db.get_bind(), "before_cursor_execute", listener)


def test_admin_jobs_search_and_status_filter_before_count_and_pagination(ctx):
    client = client_as(ctx, ctx.admin)
    search = client.get("/api/v1/admin/jobs?q=Needle%20Role&limit=25&offset=0")
    assert search.status_code == 200, search.text
    assert search.json()["total"] == 1
    assert search.json()["items"][0]["title"] == "Needle Role"

    expired = client.get("/api/v1/admin/jobs?status=EXPIRED&limit=25&offset=0")
    assert expired.status_code == 200
    assert expired.json()["total"] == 13
    assert all(item["status"] == "EXPIRED" for item in expired.json()["items"])


def test_admin_jobs_pagination_parameters_are_validated_and_admin_only(ctx):
    client = client_as(ctx, ctx.admin)
    assert client.get("/api/v1/admin/jobs?limit=10").status_code == 422
    assert client.get("/api/v1/admin/jobs?offset=-1").status_code == 422
    assert client_as(ctx, ctx.candidate).get("/api/v1/admin/jobs").status_code == 403
