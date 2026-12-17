from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.security import get_current_user
from app.models import (
    Company, Job, JobSkill, JobSource, Profile, Role, Skill, SkillRating, Subscription, User,
)
from app.routers.companies import router as companies_router


@pytest.fixture
def compat_ctx():
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    table_names = ("users", "companies", "profiles", "subscriptions", "job_sources", "jobs",
                   "skills", "job_skills", "skill_ratings", "followed_companies")
    Base.metadata.create_all(engine, tables=[Base.metadata.tables[name] for name in table_names])
    db = Session(engine, expire_on_commit=False)
    company = Company(slug="compat-acme", name="Compat Acme")
    first = User(email="compat-one@example.test", password_hash="test")
    second = User(email="compat-two@example.test", password_hash="test")
    db.add_all([company, first, second])
    db.flush()
    db.add_all([
        Profile(user_id=first.id, full_name="Candidate One", target_role="Backend Engineer"),
        Profile(user_id=second.id, full_name="Candidate Two", target_role="Backend Engineer"),
        Subscription(user_id=first.id, plan="PREMIUM", status="ACTIVE",
                     current_period_end=datetime.now(timezone.utc) + timedelta(days=30)),
        Subscription(user_id=second.id, plan="PREMIUM", status="ACTIVE",
                     current_period_end=datetime.now(timezone.utc) + timedelta(days=30)),
    ])
    source = JobSource(key="compat-gh", name="Compat Greenhouse", kind="ATS", provider="greenhouse",
                       company_id=company.id, enabled=True)
    db.add(source)
    db.flush()
    user_ref = {"value": first}
    app = FastAPI()
    app.include_router(companies_router)
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: user_ref["value"]
    client = TestClient(app)
    yield SimpleNamespace(db=db, engine=engine, company=company, source=source, first=first,
                          second=second, user_ref=user_ref, client=client)
    app.dependency_overrides.clear()
    db.close()
    engine.dispose()


def add_job(ctx, external_id, title, *, department="Engineering", skill_names=(), status="ANALYZED"):
    job = Job(
        slug=f"compat-{external_id}", company_id=ctx.company.id, source_id=ctx.source.id,
        external_id=external_id, title=title, location="Remote", work_mode="Remote",
        level="Not specified", department=department, min_experience_years=0, description="", official_url="https://example.test/job",
        apply_url="https://example.test/apply", status="ACTIVE", posted_at=datetime.now(timezone.utc),
        first_seen_at=datetime.now(timezone.utc), skill_extraction_status=status,
        skill_extraction_fingerprint="a" * 64 if status == "ANALYZED" else None,
        skill_extraction_version=1 if status == "ANALYZED" else 0,
    )
    categories = {
        "Python": "Languages", "SQL": "Databases", "REST APIs": "APIs and Architecture",
        "Docker": "Cloud and DevOps", "Communication": "Supporting Skills",
    }
    skills = {}
    for name in skill_names:
        skill = ctx.db.scalar(select(Skill).where(func.lower(Skill.name) == name.lower()))
        if skill is None:
            skill = Skill(name=name, category=categories.get(name, "Core"))
            ctx.db.add(skill)
            ctx.db.flush()
        skills[name] = skill
    job.skills = [JobSkill(skill=skill, required_level=80 if name == "Python" else 0,
                            importance="REQUIRED" if name != "Communication" else "PREFERRED",
                            origin="extracted") for name, skill in skills.items()]
    ctx.db.add(job)
    ctx.db.flush()
    return job


def test_compatibility_classifies_assessments_deduplicates_and_paginates(compat_ctx):
    ctx = compat_ctx
    good = add_job(ctx, "good", "Senior Backend Engineer II", skill_names=("Python", "SQL", "REST APIs"))
    add_job(ctx, "fallback", "Infrastructure Specialist", department="Engineering",
            skill_names=("Python", "SQL", "Docker"))
    add_job(ctx, "weak-overlap", "Support Specialist", department="Engineering", skill_names=("Python",))
    add_job(ctx, "insufficient", "Backend Engineer", skill_names=(), status="INSUFFICIENT")
    ctx.db.add_all([
        SkillRating(user_id=ctx.first.id, skill="Python", level=3, source="self"),
        SkillRating(user_id=ctx.first.id, skill="SQL", level=0, source="self"),
    ])
    ctx.db.commit()

    response = ctx.client.get(f"/companies/{ctx.company.id}/compatibility", params={"page_size": 20})
    assert response.status_code == 200
    data = response.json()
    assert response.headers["cache-control"] == "private, no-store"
    assert data["status"] == "READY" and data["target_role"] == "Backend Engineer"
    assert data["total"] == 3 and data["page_size"] == 20
    assert data["opportunities"][-1]["ranking_confidence"] == "LIMITED"
    opportunity = next(row for row in data["opportunities"] if row["job_id"] == good.id)
    assert [row["skill"] for row in opportunity["matched_skills"]] == ["Python"]
    assert [row["skill"] for row in opportunity["missing_skills"]] == ["SQL"]
    assert [row["skill"] for row in opportunity["not_assessed_skills"]] == ["REST APIs"]
    assert opportunity["assessment_coverage_percent"] == pytest.approx(66.7)
    assert opportunity["matched_skills"][0]["target_status"] == "BELOW_TARGET"
    assert data["skill_count"] == 4  # Python is counted once across all relevant jobs.
    assert len(data["missing_skills"]) == 1 and data["missing_skills"][0]["jobs_requesting"] == 2
    assert len(data["not_assessed_skills"]) == 2
    first_page = ctx.client.get(f"/companies/{ctx.company.id}/compatibility", params={"page": 1, "page_size": 1}).json()
    next_page = ctx.client.get(f"/companies/{ctx.company.id}/compatibility", params={"page": 2, "page_size": 1}).json()
    assert first_page["opportunities"][0]["job_id"] != next_page["opportunities"][0]["job_id"]
    out_of_range = ctx.client.get(f"/companies/{ctx.company.id}/compatibility", params={"page": 99, "page_size": 1}).json()
    assert out_of_range["total"] == data["total"] and out_of_range["opportunities"] == []
    assert ctx.client.get(f"/companies/{ctx.company.id}/compatibility", params={"page": 0}).status_code == 422
    assert ctx.client.get(f"/companies/{ctx.company.id}/compatibility", params={"page_size": 21}).status_code == 422


def test_compatibility_premium_gate_owner_scope_and_no_target_states(compat_ctx):
    ctx = compat_ctx
    add_job(ctx, "backend", "Backend Engineer", skill_names=("Python", "SQL", "REST APIs"))
    ctx.db.add(SkillRating(user_id=ctx.first.id, skill="Python", level=4, source="self"))
    ctx.db.commit()
    first_result = ctx.client.get(f"/companies/{ctx.company.id}/compatibility").json()
    ctx.user_ref["value"] = ctx.second
    second_result = ctx.client.get(f"/companies/{ctx.company.id}/compatibility").json()
    assert first_result["status"] == "READY"
    assert second_result["status"] == "READY"
    assert second_result["matched_skills"] == [] and second_result["missing_skills"] == []
    assert len(second_result["not_assessed_skills"]) == 3
    assert second_result["assessment_coverage_percent"] == 0
    assert second_result["opportunities"][0]["ranking_confidence"] == "LIMITED"
    assert ctx.client.get("/companies/not-a-company/compatibility").status_code == 404

    free = User(email="compat-free@example.test", password_hash="test")
    ctx.db.add(free)
    ctx.db.flush()
    ctx.db.add(Profile(user_id=free.id, full_name="Free Candidate", target_role="Backend Engineer"))
    ctx.db.commit()
    ctx.user_ref["value"] = free
    denied = ctx.client.get(f"/companies/{ctx.company.id}/compatibility")
    assert denied.status_code == 402
    assert "opportunities" not in denied.json()
    assert ctx.db.scalar(select(Subscription).where(Subscription.user_id == free.id)) is None

    ctx.user_ref["value"] = ctx.first
    profile = ctx.db.scalar(select(Profile).where(Profile.user_id == ctx.first.id))
    profile.target_role = None
    ctx.db.commit()
    assert ctx.client.get(f"/companies/{ctx.company.id}/compatibility").json()["status"] == "NO_TARGET_ROLE"
    profile.target_role = "Unsupported role"
    ctx.db.commit()
    assert ctx.client.get(f"/companies/{ctx.company.id}/compatibility").json()["status"] == "UNSUPPORTED_ROLE"

    expired = User(email="compat-expired@example.test", password_hash="test")
    ctx.db.add(expired)
    ctx.db.flush()
    ctx.db.add_all([
        Profile(user_id=expired.id, full_name="Expired Candidate", target_role="Backend Engineer"),
        Subscription(user_id=expired.id, plan="PREMIUM", status="ACTIVE",
                     current_period_end=datetime.now(timezone.utc) - timedelta(days=1)),
    ])
    ctx.db.commit()
    ctx.user_ref["value"] = expired
    assert ctx.client.get(f"/companies/{ctx.company.id}/compatibility").status_code == 402

    anonymous_app = FastAPI()
    anonymous_app.include_router(companies_router)
    anonymous_app.dependency_overrides[get_db] = lambda: ctx.db
    assert TestClient(anonymous_app).get(f"/companies/{ctx.company.id}/compatibility").status_code == 401


def test_compatibility_does_not_rank_manual_or_insufficient_mappings_as_sufficient(compat_ctx):
    ctx = compat_ctx
    job = add_job(ctx, "manual-only", "Backend Engineer", skill_names=("Python", "SQL", "REST APIs"))
    job.skill_extraction_status = "INSUFFICIENT"
    for mapping in job.skills:
        mapping.origin = "manual"
    ctx.db.commit()

    data = ctx.client.get(f"/companies/{ctx.company.id}/compatibility").json()
    opportunity = data["opportunities"][0]
    assert opportunity["requirement_count"] == 0
    assert opportunity["ranking_confidence"] == "LIMITED"
    assert opportunity["missing_skills"] == [] and opportunity["not_assessed_skills"] == []


def test_skill_demand_groups_use_existing_canonical_categories(compat_ctx):
    ctx = compat_ctx
    job = add_job(ctx, "categories", "Backend Engineer", skill_names=("Python", "Communication", "Legacy Core"))
    ctx.db.commit()
    technical = ctx.client.get(f"/companies/{ctx.company.id}/skill-demand", params={"category": "__technical__"}).json()
    professional = ctx.client.get(f"/companies/{ctx.company.id}/skill-demand", params={"category": "__professional__"}).json()
    all_skills = ctx.client.get(f"/companies/{ctx.company.id}/skill-demand").json()
    assert {item["skill"] for item in technical["items"]} == {"Python"}
    assert {item["skill"] for item in professional["items"]} == {"Communication"}
    assert "Legacy Core" in {item["skill"] for item in all_skills["items"]}
    grouped_names = {item["skill"] for item in technical["items"]} | {item["skill"] for item in professional["items"]}
    assert "Legacy Core" not in grouped_names
