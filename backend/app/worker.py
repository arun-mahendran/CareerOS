"""Background job-sync worker. Run as its own process (never inside Uvicorn, so reloads/workers don't duplicate it):

    python -m app.worker            # loop every JOB_SYNC_INTERVAL_MINUTES
    python -m app.worker --once     # single pass (cron-friendly)

A Postgres advisory lock keeps a single scheduler active even if several workers start; per-source locks
prevent overlapping syncs of the same source (e.g. a manual admin sync during a scheduled run).
"""
import argparse
import logging
import time

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import SessionLocal, engine
from app.services.job_sources import sync_all

log = logging.getLogger("careeros.worker")
SCHEDULER_LOCK_ID = 774_201_001


def _log_results(results: dict) -> None:
    ok = sum(1 for r in results.values() if r.get("ok"))
    log.info("sync pass finished: %d/%d sources ok, %d new jobs", ok, len(results),
             sum(r.get("new", 0) for r in results.values()))


def one_pass() -> None:
    """Run one lock-protected pass and release every database connection afterward."""
    if engine.dialect.name == "postgresql":
        with engine.connect() as conn:
            acquired = conn.execute(
                text("SELECT pg_try_advisory_lock(:k)"), {"k": SCHEDULER_LOCK_ID}
            ).scalar()
            if not acquired:
                log.info("another sync worker is active; skipping one-shot pass")
                return
            try:
                with Session(bind=conn, autoflush=False, expire_on_commit=False) as db:
                    _log_results(sync_all(db))
            finally:
                conn.execute(
                    text("SELECT pg_advisory_unlock(:k)"), {"k": SCHEDULER_LOCK_ID}
                )
        return
    with SessionLocal() as db:
        _log_results(sync_all(db))


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    ap = argparse.ArgumentParser()
    ap.add_argument("--once", action="store_true")
    args = ap.parse_args()
    if args.once:
        one_pass()
        return
    interval = max(5, get_settings().JOB_SYNC_INTERVAL_MINUTES) * 60
    with engine.connect() as conn:
        if engine.dialect.name == "postgresql" and not conn.execute(text("SELECT pg_try_advisory_lock(:k)"), {"k": SCHEDULER_LOCK_ID}).scalar():
            log.warning("another sync worker is already running; exiting")
            return
        log.info("job sync worker started, interval %d min", interval // 60)
        while True:
            try:
                with SessionLocal() as db:
                    _log_results(sync_all(db))
            except Exception:
                log.exception("sync pass failed")
            time.sleep(interval)


if __name__ == "__main__":
    main()
