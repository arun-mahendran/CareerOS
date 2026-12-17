"""Admin role catalog and role analysis use isolated SQLite only."""
import os
from types import SimpleNamespace

os.environ["DATABASE_URL"] = "sqlite://"
os.environ["JWT_SECRET_KEY"] = "admin-roles-tests-only-not-a-production-secret"

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.security import get_current_user
from app.models import Skill, SkillGapItem, User
from app.models.user import Role
from app.routers.admin import router as admin_router
from app.services.skill_service import ROLE_TEMPLATES, analyze
from app.schemas.user import SUPPORTED_TARGET_ROLES

TABLES = ("users", "skills", "user_skills", "skill_gaps", "skill_gap_items")


@pytest.fixture
def ctx():
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine, tables=[Base.metadata.tables[name] for name in TABLES])
    with Session(engine, expire_on_commit=False) as db:
        admin = User(email="admin@example.test", password_hash="test-only", role=Role.ADMIN)
        candidate = User(email="candidate@example.test", password_hash="test-only", role=Role.CANDIDATE)
        db.add_all([admin, candidate])
        db.flush()
        mapped_skills = {
            name: category
            for template in ROLE_TEMPLATES.values()
            for name, (_, _, category) in template.items()
        }
        db.add_all([Skill(name=name, category=category) for name, category in mapped_skills.items()])
        db.add(Skill(name="Unmapped catalog skill", category="Other"))
        db.commit()

        app = FastAPI()
        app.include_router(admin_router, prefix="/api/v1")
        app.dependency_overrides[get_db] = lambda: db
        yield SimpleNamespace(db=db, admin=admin, candidate=candidate, app=app)
    engine.dispose()


def client_as(ctx, user):
    ctx.app.dependency_overrides[get_current_user] = lambda: user
    return TestClient(ctx.app)


def test_admin_role_catalog_reports_supported_roles_and_skill_mapping_counts(ctx):
    response = client_as(ctx, ctx.admin).get("/api/v1/admin/roles")
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["total_roles"] == len(SUPPORTED_TARGET_ROLES) == 7
    assert {role["name"] for role in payload["roles"]} == SUPPORTED_TARGET_ROLES
    assert all(role["requirements"] for role in payload["roles"])
    assert payload["unique_skills"] == ctx.db.query(Skill).count()
    assert payload["required_mappings"] == sum(
        importance == "REQUIRED"
        for template in ROLE_TEMPLATES.values()
        for _, importance, _ in template.values()
    )
    assert payload["preferred_mappings"] == sum(
        importance == "PREFERRED"
        for template in ROLE_TEMPLATES.values()
        for _, importance, _ in template.values()
    )
    assert payload["missing_catalog_skills"] == []


def test_role_catalog_is_admin_only(ctx):
    response = client_as(ctx, ctx.candidate).get("/api/v1/admin/roles")
    assert response.status_code == 403


@pytest.mark.parametrize("target_role", sorted(SUPPORTED_TARGET_ROLES))
def test_each_supported_role_analysis_uses_its_configured_template(ctx, target_role):
    gap = analyze(ctx.db, ctx.candidate.id, "ROLE", target_role, None)
    items = ctx.db.query(SkillGapItem).filter(SkillGapItem.gap_id == gap.id).all()
    names = [item.skill.name for item in items]
    assert len(names) == len(set(names))
    assert set(names) == set(ROLE_TEMPLATES[target_role])


def test_new_role_template_skills_use_specific_extractor_categories(ctx):
    react = ctx.db.query(Skill).filter(Skill.name == "React").one()
    ctx.db.delete(react)
    ctx.db.flush()

    analyze(ctx.db, ctx.candidate.id, "ROLE", "Frontend Engineer", None)

    recreated = ctx.db.query(Skill).filter(Skill.name == "React").one()
    assert recreated.category == "Frameworks"
