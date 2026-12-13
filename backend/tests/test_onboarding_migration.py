import importlib.util
import sqlite3
from pathlib import Path

from app.models import Profile


def test_backfill_marks_preexisting_role_profiles_but_not_new_unselected_profiles(monkeypatch):
    assert Profile.__table__.c.target_role.nullable is True
    assert Profile.__table__.c.target_role.default is None
    assert Profile.__table__.c.onboarded.server_default is not None
    migration_path = Path(__file__).parents[1] / "alembic" / "versions" / "0008_candidate_onboarding.py"
    spec = importlib.util.spec_from_file_location("candidate_onboarding_migration", migration_path)
    migration = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(migration)

    connection = sqlite3.connect(":memory:")
    connection.execute("CREATE TABLE profiles (target_role TEXT, onboarded BOOLEAN NOT NULL)")
    connection.executemany(
        "INSERT INTO profiles VALUES (?, ?)",
        [("Frontend Engineer", False), (None, False)],
    )
    monkeypatch.setattr(migration.op, "execute", lambda statement: connection.execute(str(statement)))
    monkeypatch.setattr(migration.op, "alter_column", lambda *_args, **_kwargs: None)

    migration.upgrade()

    assert connection.execute("SELECT target_role, onboarded FROM profiles WHERE target_role IS NOT NULL").fetchone() == (
        "Frontend Engineer", 1,
    )
    assert connection.execute("SELECT onboarded FROM profiles WHERE target_role IS NULL").fetchone() == (0,)
    connection.close()
