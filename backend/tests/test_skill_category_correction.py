"""Skill category correction planning and idempotence, isolated to SQLite."""
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.database import Base
from app.models import Skill
from scripts.correct_skill_categories import apply_corrections, plan_corrections


def test_category_correction_is_dry_run_safe_and_idempotent():
    engine = create_engine("sqlite://", poolclass=StaticPool)
    Base.metadata.create_all(engine, tables=[Base.metadata.tables["skills"]])
    with Session(engine) as db:
        wrong = Skill(name="React", category="Core")
        correct = Skill(name="Python", category="Languages")
        unrelated = Skill(name="Unmapped test concept", category="Core")
        db.add_all([wrong, correct, unrelated])
        db.flush()

        planned = plan_corrections(db)
        assert planned == [{"skill": "React", "current": "Core", "proposed": "Frameworks"}]
        assert wrong.category == "Core"  # Planning does not write.

        assert apply_corrections(db, planned) == 1
        db.flush()
        assert wrong.category == "Frameworks"
        assert correct.category == "Languages"
        assert unrelated.category == "Core"
        assert plan_corrections(db) == []  # Second run is a no-op.
    engine.dispose()

