"""Isolated skill analysis tests; never connect to a deployed database."""
import os
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

os.environ["DATABASE_URL"] = "sqlite://"
os.environ["JWT_SECRET_KEY"] = "job-skill-tests-only-not-a-production-secret"

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.security import get_current_user
from app.models import (
    ActivityEvent, Company, Job, JobSkill, JobSource, Skill, SkillGap, SkillGapItem,
    SkillRating, Subscription, User,
)
from app.routers import skills as skills_router
from app.services import ai_service, skill_service

TABLE_NAMES = (
    "users", "companies", "job_sources", "jobs", "skills", "job_skills",
    "skill_ratings", "subscriptions", "skill_gaps", "skill_gap_items", "activity_events",
)


@pytest.fixture
def ctx():
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine, tables=[Base.metadata.tables[name] for name in TABLE_NAMES])
    with Session(engine, expire_on_commit=False) as db:
        user = User(email="candidate@example.test", password_hash="test-only")
        db.add(user)
        db.flush()
        db.add(Subscription(user_id=user.id, plan="PREMIUM", status="ACTIVE",
                            current_period_end=datetime.now(timezone.utc) + timedelta(days=10),
                            free_analyses_total=3, free_analyses_used=0, free_analyses_reserved=0))
        company = Company(slug="example", name="Example")
        db.add(company)
        db.flush()
        source = JobSource(key="example-board", name="Example board", kind="ATS", provider="greenhouse",
                           board_token="example", company_id=company.id, enabled=True, is_demo=False)
        db.add(source)
        db.flush()
        job = _job(company.id, source.id)
        db.add(job)
        db.commit()

        app = FastAPI()
        app.include_router(skills_router.router, prefix="/api/v1")

        def db_dependency():
            with Session(engine, expire_on_commit=False) as request_db:
                yield request_db

        app.dependency_overrides[get_db] = db_dependency
        app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=user.id)
        with TestClient(app) as client:
            yield SimpleNamespace(client=client, db=db, engine=engine, job=job, user=user)
    engine.dispose()


def _job(company_id, source_id, description=None):
    return Job(
        slug=f"example-{id(description)}", company_id=company_id, source_id=source_id,
        external_id=f"ext-{id(description)}", title="Software Engineer", location="Remote",
        work_mode="Remote", level="Not specified", min_experience_years=0, description=description or "",
        requirements=None, official_url="https://example.test/jobs/1", apply_url="https://example.test/jobs/1",
        status="ACTIVE", posted_at=datetime.now(timezone.utc), content_hash="test-content-v1",
    )


def test_active_premium_analysis_extracts_description_skills_with_unknown_levels(ctx):
    ctx.job.description = """Requirements
- Strong React and TypeScript fundamentals.
- Experience with Node.js and GraphQL.
"""
    ctx.db.add(SkillRating(user_id=ctx.user.id, skill="React.js", level=3, source="assessment"))
    ctx.db.commit()

    response = ctx.client.post("/api/v1/skill-gaps/analyze", json={
        "target_type": "JOB", "job_id": ctx.job.id, "use_ai_actions": False,
    })

    assert response.status_code == 201
    result = response.json()
    items = result["strong"] + result["partial"] + result["missing"]
    by_name = {item["skill"]: item for item in items}
    assert set(by_name) == {"React", "TypeScript", "Node.js", "GraphQL"}
    assert by_name["React"]["current_level"] == 75
    assert by_name["React"]["state"] == "STRONG"
    assert by_name["React"]["required_level"] is None
    assert by_name["React"]["level_basis"] == "UNSPECIFIED"


def test_structured_requirements_are_preserved_and_description_can_fill_gaps(ctx):
    ctx.job.description = "Requirements\n- Strong Python skills.\n- Strong Docker experience.\n"
    react = Skill(name="React", category="Frameworks")
    ctx.db.add(react)
    ctx.db.flush()
    ctx.db.add(JobSkill(job_id=ctx.job.id, skill_id=react.id, required_level=80, importance="PREFERRED"))
    ctx.db.commit()

    response = ctx.client.post("/api/v1/skill-gaps/analyze", json={
        "target_type": "JOB", "job_id": ctx.job.id,
    })

    assert response.status_code == 201
    result = response.json()
    items = result["strong"] + result["partial"] + result["missing"]
    by_name = {item["skill"]: item for item in items}
    assert set(by_name) == {"React", "Python", "Docker"}
    assert by_name["React"]["required_level"] == 80
    assert by_name["React"]["importance"] == "PREFERRED"
    assert by_name["Python"]["required_level"] is None


def test_job_analysis_never_calls_gemini_even_when_configured(ctx, monkeypatch):
    ctx.job.description = "A meaningful description with Python and SQL experience. " + ("Details. " * 40)
    ctx.db.commit()
    monkeypatch.setattr(skill_service, "extract_job_requirements", lambda *_: [
        skill_service.JobRequirement("Python", None, "REQUIRED"),
    ])
    monkeypatch.setattr("app.core.config.get_settings", lambda: SimpleNamespace(GEMINI_API_KEY="test-key"))
    calls = []

    def gemini(*args, **_kwargs):
        calls.append(args)
        raise AssertionError("Job-Specific Analysis must not call Gemini")

    monkeypatch.setattr(ai_service, "analyze_job_requirements", gemini)
    monkeypatch.setattr(ai_service, "_json", gemini)
    response = ctx.client.post("/api/v1/skill-gaps/analyze", json={
        "target_type": "JOB", "job_id": ctx.job.id, "use_ai_actions": True,
    })
    assert response.status_code == 201
    assert calls == []
    names = {item["skill"] for group in response.json().values() if isinstance(group, list) for item in group}
    assert names == {"Python"}


def test_job_with_insufficient_deterministic_requirements_returns_limited_info(ctx):
    ctx.job.description = "About the team\nWe use Python and SQL in our current stack."
    ctx.db.commit()

    response = ctx.client.post("/api/v1/skill-gaps/analyze", json={
        "target_type": "JOB", "job_id": ctx.job.id,
    })

    assert response.status_code == 422
    assert "not include enough skill requirements" in response.json()["detail"]


def test_role_analysis_keeps_optional_ai_actions(ctx, monkeypatch):
    calls = []
    monkeypatch.setattr(skill_service, "user_levels", lambda *_: {})
    monkeypatch.setattr(skills_router, "candidate_facts", lambda *_: {"summary": "test"})
    monkeypatch.setattr(ai_service, "skill_gap_actions", lambda _facts, gaps: calls.append(gaps) or {"React": "Build a UI project."})

    response = ctx.client.post("/api/v1/skill-gaps/analyze", json={
        "target_type": "ROLE", "target_role": "Frontend Engineer", "use_ai_actions": True,
    })

    assert response.status_code == 201
    assert calls and any(gap["skill"] == "React" for gap in calls[0])
    react = next(item for group in response.json().values() if isinstance(group, list) for item in group if item["skill"] == "React")
    assert react["recommended_action"] == "Build a UI project."


def test_gemini_extractor_rejects_invalid_structured_output(monkeypatch):
    monkeypatch.setattr(ai_service, "_json", lambda *_args, **_kwargs: {
        "required_skills": "Python", "preferred_skills": [],
    })
    with pytest.raises(HTTPException) as error:
        ai_service.analyze_job_requirements("Experience with Python")
    assert error.value.status_code == 502

