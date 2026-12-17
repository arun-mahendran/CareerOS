"""Plan or explicitly apply safe, idempotent canonical skill category corrections.

Run without flags to print a read-only plan. ``--apply`` is intentionally explicit
and only permits a local PostgreSQL development database.
"""
from __future__ import annotations

import argparse
import json

from sqlalchemy import func, select, update
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import SessionLocal, engine
from app.models import Skill
from app.services.job_skill_extraction import SKILLS

CORRECTIONS = {
    definition.name: definition.category
    for definition in SKILLS
    if definition.category != "Core"
}
_CORRECTIONS_BY_KEY = {name.casefold(): category for name, category in CORRECTIONS.items()}


def plan_corrections(db: Session) -> list[dict[str, str]]:
    """Return only exact canonical names whose current category is generic Core."""
    rows = db.scalars(
        select(Skill)
        .where(func.lower(Skill.name).in_([name.casefold() for name in CORRECTIONS]))
        .order_by(Skill.name)
    ).all()
    return [
        {"skill": row.name, "current": row.category, "proposed": _CORRECTIONS_BY_KEY[row.name.casefold()]}
        for row in rows
        if row.category == "Core" and row.name.casefold() in _CORRECTIONS_BY_KEY
    ]


def apply_corrections(db: Session, candidates: list[dict[str, str]]) -> int:
    """Update rows only if they still match the reviewed source category."""
    updated = 0
    for item in candidates:
        result = db.execute(
            update(Skill)
            .where(Skill.name == item["skill"], Skill.category == item["current"])
            .values(category=item["proposed"])
        )
        if result.rowcount != 1:
            raise RuntimeError(f"Skill category changed since planning: {item['skill']}")
        updated += 1
    return updated


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Persist the displayed correction plan.")
    args = parser.parse_args()

    settings = get_settings()
    url = make_url(settings.DATABASE_URL)
    if (
        settings.APP_ENV.lower() != "development"
        or url.get_backend_name() != "postgresql"
        or url.host not in {"localhost", "127.0.0.1", "::1"}
    ):
        raise SystemExit("Refusing to inspect or write outside a local PostgreSQL development database.")
    if engine.url.get_backend_name() != "postgresql" or engine.url.host not in {"localhost", "127.0.0.1", "::1"}:
        raise SystemExit("Refusing: the active SQLAlchemy engine is not local PostgreSQL.")

    changed = 0
    with SessionLocal.begin() as db:
        candidates = plan_corrections(db)
        print(json.dumps({"mode": "apply" if args.apply else "dry-run", "planned": candidates}, indent=2))
        if args.apply:
            changed = apply_corrections(db, candidates)
    if args.apply:
        print(json.dumps({"updated": changed}))


if __name__ == "__main__":
    main()
