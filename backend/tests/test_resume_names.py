"""Owner-scoped resume document naming tests using an isolated SQLite database."""
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session

from app.core.database import Base, get_db
from app.core.security import get_current_user
from app.models import ResumeDocument, User
from app.routers import data as data_router


@pytest.fixture
def ctx(tmp_path):
    engine = create_engine(
        f"sqlite:///{tmp_path / 'resume-names.sqlite'}",
        connect_args={"check_same_thread": False, "timeout": 20},
    )

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")

    Base.metadata.create_all(engine, tables=[User.__table__, ResumeDocument.__table__])
    with Session(engine, expire_on_commit=False) as db:
        owner = User(email="owner@example.com", password_hash="test-hash")
        other = User(email="other@example.com", password_hash="test-hash")
        db.add_all([owner, other])
        db.commit()
        app = FastAPI()
        app.include_router(data_router.router, prefix="/api/v1")

        def db_dependency():
            with Session(engine, expire_on_commit=False) as request_db:
                yield request_db

        app.dependency_overrides[get_db] = db_dependency
        current_user = SimpleNamespace(id=owner.id)
        app.dependency_overrides[get_current_user] = lambda: current_user
        with TestClient(app) as client:
            yield SimpleNamespace(client=client, current_user=current_user, owner=owner, other=other, engine=engine)
    engine.dispose()


def create(client, title, **extra):
    return client.post("/api/v1/data/resumes", json={"rows": [{"title": title, **extra}]})


def test_duplicate_creation_is_case_insensitive_and_trims_edges(ctx):
    response = create(ctx.client, "  Frontend Resume  ")
    assert response.status_code == 201
    assert response.json()[0]["title"] == "Frontend Resume"

    duplicate = create(ctx.client, "frontend resume")
    assert duplicate.status_code == 409
    assert duplicate.json()["detail"] == "A resume with this name already exists. Please choose a different name."


def test_names_are_unique_per_user_and_auto_numbering_is_case_insensitive(ctx):
    assert create(ctx.client, "Frontend Resume").status_code == 201
    ctx.current_user.id = ctx.other.id
    assert create(ctx.client, "Frontend Resume").status_code == 201
    ctx.current_user.id = ctx.owner.id

    auto = ctx.client.post("/api/v1/data/resumes", json={"rows": [{"auto_name": True, "target_role": "frontend"}]})
    assert auto.status_code == 201
    assert auto.json()[0]["title"] == "frontend Resume (2)"


def test_rename_excludes_current_resume_and_rejects_other_owned_duplicate(ctx):
    first = create(ctx.client, "Frontend Resume").json()[0]
    second = create(ctx.client, "Backend Resume").json()[0]

    same_name = ctx.client.patch(f"/api/v1/data/resumes?eq.id={first['id']}", json={"title": " FRONTEND RESUME "})
    assert same_name.status_code == 200
    conflict = ctx.client.patch(f"/api/v1/data/resumes?eq.id={second['id']}", json={"title": "frontend resume"})
    assert conflict.status_code == 409

    ctx.current_user.id = ctx.other.id
    unauthorized = ctx.client.patch(f"/api/v1/data/resumes?eq.id={first['id']}", json={"title": "Taken"})
    assert unauthorized.status_code == 404


def test_optimized_version_can_share_name_with_its_source(ctx):
    source = create(ctx.client, "Frontend Resume", data={"summary": "source"}).json()[0]
    optimized = create(ctx.client, "Frontend Resume", data={
        "summary": "optimized",
        "studio": {"sourceResumeId": source["id"], "version": 2},
    })
    assert optimized.status_code == 201
    assert optimized.json()[0]["title"] == source["title"]

    independent = create(ctx.client, "Frontend Resume")
    assert independent.status_code == 409
