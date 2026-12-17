"""Resumable deterministic job skill backfill. Defaults to read-only dry-run."""
from __future__ import annotations

import argparse
import json
import time

from sqlalchemy import func, inspect, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import selectinload

from app.core.config import get_settings
from app.core.database import SessionLocal, engine
from app.models import Job, JobSkill, JobSource, Skill
from app.services.job_skill_extraction import EXTRACTION_VERSION, extraction_fingerprint, extract_job_requirements
from app.services.job_sources import _extract_job_skills


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--write", action="store_true", help="Persist changes. Omit for dry-run.")
    parser.add_argument("--batch-size", type=int, default=100)
    args = parser.parse_args()
    if not 1 <= args.batch_size <= 500:
        parser.error("--batch-size must be between 1 and 500")
    settings = get_settings()
    url = make_url(settings.DATABASE_URL)
    if settings.APP_ENV.lower() != "development" or url.host not in {None, "localhost", "127.0.0.1", "::1"}:
        raise SystemExit("Refusing to run outside a local development database.")

    started = time.perf_counter()
    counts = {"eligible": 0, "processed": 0, "already_current": 0, "successfully_extracted": 0,
              "insufficient_data": 0, "failures": 0, "awaiting": 0}
    cursor: str | None = None
    if not args.write and "skill_extraction_status" not in {col["name"] for col in inspect(engine).get_columns("jobs")}:
        # The current database may not yet have the separately reviewed migration.
        # This read-only path reports projected extraction coverage without ORM writes.
        with engine.connect() as conn:
            transaction = conn.begin()
            try:
                conn.exec_driver_sql("SET TRANSACTION READ ONLY")
                counts["eligible"] = conn.scalar(text(
                    "SELECT count(*) FROM jobs j JOIN job_sources s ON s.id=j.source_id "
                    "WHERE j.status='ACTIVE' AND s.enabled AND NOT s.is_demo"
                )) or 0
                catalog = conn.execute(text("SELECT name FROM skills")).scalars().all()
                while True:
                    rows = conn.execute(text(
                        "SELECT j.id,j.description,j.requirements FROM jobs j JOIN job_sources s ON s.id=j.source_id "
                        "WHERE j.status='ACTIVE' AND s.enabled AND NOT s.is_demo AND (:cursor IS NULL OR j.id>:cursor) "
                        "ORDER BY j.id LIMIT :batch"
                    ), {"cursor": cursor, "batch": args.batch_size}).all()
                    if not rows:
                        break
                    cursor = rows[-1].id
                    for _, description, requirements in rows:
                        counts["processed"] += 1
                        found = extract_job_requirements("\n".join(filter(None, (description, requirements))), catalog)
                        counts["successfully_extracted" if found else "insufficient_data"] += 1
                        counts["awaiting"] += 1
            finally:
                transaction.rollback()
        counts["elapsed_seconds"] = round(time.perf_counter() - started, 2)
        counts["mode"] = "dry-run"
        counts["coverage_percent"] = round(100 * counts["successfully_extracted"] / counts["eligible"], 1) if counts["eligible"] else 0
        print(json.dumps(counts))
        return
    with SessionLocal() as db:
        counts["eligible"] = db.scalar(select(func.count(Job.id)).join(JobSource).where(
            Job.status == "ACTIVE", JobSource.enabled.is_(True), JobSource.is_demo.is_(False)
        )) or 0
        skill_rows = db.scalars(select(Skill)).all()
        catalog = [skill.name for skill in skill_rows]
        skill_cache = {skill.name.casefold(): skill for skill in skill_rows}
        while True:
            stmt = (select(Job).join(JobSource).where(
                Job.status == "ACTIVE", JobSource.enabled.is_(True), JobSource.is_demo.is_(False)
            ).order_by(Job.id).limit(args.batch_size).options(
                selectinload(Job.skills).selectinload(JobSkill.skill)
            ))
            if cursor:
                stmt = stmt.where(Job.id > cursor)
            jobs = db.scalars(stmt).all()
            if not jobs:
                break
            cursor = jobs[-1].id
            for job in jobs:
                fingerprint = extraction_fingerprint(job.description, job.requirements)
                if (job.skill_extraction_fingerprint == fingerprint
                        and job.skill_extraction_version == EXTRACTION_VERSION
                        and job.skill_extraction_status in {"ANALYZED", "INSUFFICIENT"}):
                    counts["already_current"] += 1
                    counts["successfully_extracted" if job.skill_extraction_status == "ANALYZED" else "insufficient_data"] += 1
                    continue
                counts["processed"] += 1
                found = extract_job_requirements(
                    "\n".join(filter(None, (job.description, job.requirements))), catalog
                )
                if found:
                    counts["successfully_extracted"] += 1
                else:
                    counts["insufficient_data"] += 1
                if args.write:
                    try:
                        with db.begin_nested():
                            _extract_job_skills(db, job, fingerprint, catalog, skill_cache)
                    except Exception:
                        counts["failures"] += 1
                        job.skill_extraction_status = "FAILED"
                else:
                    counts["awaiting"] += 1
            if args.write:
                db.commit()
            else:
                db.rollback()
    counts["elapsed_seconds"] = round(time.perf_counter() - started, 2)
    counts["mode"] = "write" if args.write else "dry-run"
    counts["coverage_percent"] = round(100 * counts["successfully_extracted"] / counts["eligible"], 1) if counts["eligible"] else 0
    print(json.dumps(counts))


if __name__ == "__main__":
    main()
