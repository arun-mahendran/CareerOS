"""Job source synchronization.

Real listings come only from configured sources whose `provider` is a supported official public job-board API
(see job_providers.py). Sync is idempotent: jobs are keyed by (source_id, external_id).
"""
from __future__ import annotations

import hashlib
import json
import logging
import re
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from sqlalchemy import or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, load_only, selectinload

from app.models import Company, FollowedCompany, Job, JobSkill, JobSource, Notification, Skill
from app.services.job_providers import PROVIDERS, VERIFIED_PUBLICATION_PROVIDERS, NormalizedJob, ProviderError
from app.services.skill_service import category_for_skill, get_or_create_skill
from app.services.job_skill_extraction import EXTRACTION_VERSION, extraction_fingerprint, extract_job_requirements
from app.utils import utcnow

log = logging.getLogger("careeros.sync")
LOCK_TTL = timedelta(minutes=15)
EXPIRE_AFTER = timedelta(hours=6)  # a job must be absent from successful fetches this long before it is expired


# ---------------------------------------------------------------- real provider sync
@dataclass
class SyncResult:
    ok: bool
    fetched: int = 0
    new: int = 0
    updated: int = 0
    unchanged: int = 0
    expired: int = 0
    notifications: int = 0
    error_kind: str | None = None
    error: str | None = None
    skipped: bool = False

    def as_dict(self) -> dict:
        return self.__dict__.copy()


def _hash(n: NormalizedJob) -> str:
    keys = ("title", "description", "location", "department", "employment_type", "work_mode", "salary", "apply_url")
    return hashlib.sha256(json.dumps({k: getattr(n, k) for k in keys}, sort_keys=True, default=str).encode()).hexdigest()


def _slug(source: JobSource, ext: str) -> str:
    base = re.sub(r"[^a-z0-9-]+", "-", f"{source.provider}-{source.board_token}-{ext}".lower()).strip("-")
    return base[:110] + "-" + hashlib.md5(ext.encode()).hexdigest()[:8] if len(base) > 118 else base


def acquire_lock(db: Session, source_id: str) -> bool:
    now = utcnow()
    res = db.execute(update(JobSource).where(JobSource.id == source_id).where(
        or_(JobSource.sync_started_at.is_(None), JobSource.sync_started_at < now - LOCK_TTL)
    ).values(sync_started_at=now))
    db.commit()
    return res.rowcount == 1


def release_lock(db: Session, source_id: str) -> None:
    db.execute(update(JobSource).where(JobSource.id == source_id).values(sync_started_at=None))
    db.commit()


def notify_followers(db: Session, job: Job) -> int:
    """One notification per (user, job discovery). Unique constraint guards against races."""
    sent = 0
    key = f"job-new:{job.id}"
    followers = db.scalars(select(FollowedCompany.user_id).where(FollowedCompany.company_id == job.company_id)).all()
    for uid in followers:
        if db.scalar(select(Notification.id).where(Notification.user_id == uid, Notification.dedupe_key == key)):
            continue
        try:
            with db.begin_nested():
                db.add(Notification(user_id=uid, type="COMPANY_ALERT", dedupe_key=key,
                                    title=f"New role at {job.company.name}: {job.title}"[:200],
                                    body=job.location, link=f"/jobs/{job.id}"))
            sent += 1
        except IntegrityError:
            pass
    return sent


def apply_listings(db: Session, source: JobSource, listings: list[NormalizedJob]) -> SyncResult:
    """Insert new, update changed, touch unchanged, and safely expire listings no longer published."""
    now = utcnow()
    r = SyncResult(ok=True, fetched=len(listings))
    existing = {j.external_id: j for j in db.scalars(
        select(Job).where(Job.source_id == source.id).options(load_only(
            Job.id, Job.external_id, Job.content_hash, Job.status, Job.posted_at, Job.first_seen_at,
            Job.missing_since, Job.skill_extraction_status, Job.skill_extraction_fingerprint,
            Job.skill_extraction_version,
        ))
    ).all()}
    seen: set[str] = set()
    processed: set[str] = set()
    new_jobs: list[Job] = []
    new_job_objects: set[Job] = set()
    changed_existing: dict[str, NormalizedJob] = {}
    pending_existing: list[Job] = []

    for n in listings:
        if n.external_id in seen:
            continue
        seen.add(n.external_id)
        job = existing.get(n.external_id)
        if job is None or job.content_hash != _hash(n):
            if job is not None:
                changed_existing[job.id] = n
        elif (job.skill_extraction_fingerprint is None
              or job.skill_extraction_version != EXTRACTION_VERSION
              or job.skill_extraction_status in {"PENDING", "FAILED"}):
            pending_existing.append(job)

    requirements_by_id = {}
    if changed_existing:
        requirements_by_id = dict(db.execute(
            select(Job.id, Job.requirements).where(Job.id.in_(changed_existing))
        ).all())
    pending_text_by_id = {}
    pending_existing_ids = {job.id for job in pending_existing}
    if pending_existing:
        pending_text_by_id = {
            row.id: (row.description, row.requirements)
            for row in db.execute(
                select(Job.id, Job.description, Job.requirements)
                .where(Job.id.in_([job.id for job in pending_existing]))
            )
        }

    extraction_candidates: list[Job] = []
    for n in listings:
        if n.external_id in processed:
            continue
        processed.add(n.external_id)
        h = _hash(n)
        job = existing.get(n.external_id)
        if job is None:
            job = Job(source_id=source.id, external_id=n.external_id, slug=_slug(source, n.external_id),
                      company_id=source.company_id, first_seen_at=now, level="Not specified", min_experience_years=0)
            db.add(job)
            new_jobs.append(job)
            new_job_objects.add(job)
            r.new += 1
        elif job.content_hash != h:
            r.updated += 1
        else:
            r.unchanged += 1
        if job.content_hash != h:
            job.title = n.title[:200]
            job.description = n.description or ""
            job.location = (n.location or "Not specified")[:160]
            job.work_mode = n.work_mode or "Not specified"
            job.department = (n.department or None) and n.department[:160]
            job.employment_type = (n.employment_type or None) and n.employment_type[:60]
            job.salary = (n.salary or None) and n.salary[:80]
            job.official_url = n.official_url[:400]
            job.apply_url = n.apply_url[:400]
            job.content_hash = h
        verified_published_at = n.published_at if source.provider in VERIFIED_PUBLICATION_PROVIDERS else None
        job.posted_at = verified_published_at or job.posted_at or job.first_seen_at or now
        job.posted_at_known = verified_published_at is not None
        job.source_updated_at = n.source_updated_at
        job.last_seen_at = now
        job.missing_since = None
        if job.status != "ACTIVE" and job.status in ("EXPIRED",):
            job.status = "ACTIVE"
        if job in new_job_objects or job.id in changed_existing:
            job.requirements = requirements_by_id.get(job.id)
            extraction_candidates.append(job)
        elif job.id in pending_existing_ids:
            description, requirements = pending_text_by_id[job.id]
            job.description = description
            job.requirements = requirements
            extraction_candidates.append(job)
    # Reconcile: only after a successful fetch, and only after a grace period of continued absence.
    for ext, job in existing.items():
        if ext in seen or job.status != "ACTIVE":
            continue
        if job.missing_since is None:
            job.missing_since = now
        elif now - _aware(job.missing_since) >= EXPIRE_AFTER:
            job.status = "EXPIRED"
            r.expired += 1
    db.flush()

    extract_jobs = []
    for job in extraction_candidates:
        try:
            fingerprint = extraction_fingerprint(job.description, job.requirements)
            if (job.skill_extraction_fingerprint != fingerprint
                    or job.skill_extraction_version != EXTRACTION_VERSION
                    or job.skill_extraction_status in {"PENDING", "FAILED"}):
                extract_jobs.append((job, fingerprint))
        except Exception:
            log.exception("Skill extraction fingerprint failed for job %s", job.id)
            job.skill_extraction_status = "FAILED"

    if extract_jobs:
        existing_extract_ids = [job.id for job, _ in extract_jobs if job not in new_job_objects]
        if existing_extract_ids:
            db.scalars(select(Job).where(Job.id.in_(existing_extract_ids)).options(
                load_only(Job.id),
                selectinload(Job.skills).load_only(
                    JobSkill.id, JobSkill.job_id, JobSkill.skill_id, JobSkill.required_level,
                    JobSkill.importance, JobSkill.origin,
                ).selectinload(JobSkill.skill).load_only(Skill.id, Skill.name, Skill.category),
            )).all()
        skill_rows = db.scalars(select(Skill).options(load_only(Skill.id, Skill.name, Skill.category))).all()
        skill_catalog = [skill.name for skill in skill_rows]
        skills_by_name = {skill.name.casefold(): skill for skill in skill_rows}
        for job, fingerprint in extract_jobs:
            try:
                with db.begin_nested():
                    _extract_job_skills(db, job, fingerprint, skill_catalog, skills_by_name)
            except Exception:
                log.exception("Skill extraction failed for job %s", job.id)
                job.skill_extraction_status = "FAILED"

    for job in new_jobs:
        r.notifications += notify_followers(db, job)
    return r


def _extract_job_skills(db: Session, job: Job, fingerprint: str, catalog: list[str] | None = None,
                        skill_cache: dict[str, Skill] | None = None) -> None:
    skill_cache = skill_cache if skill_cache is not None else {s.name.casefold(): s for s in db.scalars(select(Skill)).all()}
    catalog = catalog if catalog is not None else list(skill_cache)
    description = "\n".join(filter(None, (job.description, job.requirements)))
    extracted = extract_job_requirements(description, catalog)
    by_name = {item.skill.casefold(): item for item in extracted}
    current = {mapping.skill.name.casefold(): mapping for mapping in job.skills
               if mapping.origin == "extracted"}
    for key, mapping in current.items():
        if key not in by_name:
            job.skills.remove(mapping)
            db.delete(mapping)
    for key, item in by_name.items():
        existing = next((mapping for mapping in job.skills if mapping.skill.name.casefold() == key), None)
        if existing:
            continue
        skill = skill_cache.get(key)
        if skill is None:
            skill = get_or_create_skill(db, item.skill, category_for_skill(item.skill))
            skill_cache[key] = skill
        job.skills.append(JobSkill(
            skill=skill,
            required_level=item.level or 0,
            importance=item.importance,
            origin="extracted",
        ))
    job.skill_extraction_fingerprint = fingerprint
    job.skill_extraction_version = EXTRACTION_VERSION
    job.skill_extracted_at = utcnow()
    job.skill_extraction_status = "ANALYZED" if extracted else "INSUFFICIENT"


def _aware(d: datetime) -> datetime:
    from datetime import timezone
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def test_source(source: JobSource) -> SyncResult:
    """Fetch and parse without writing jobs."""
    p = PROVIDERS.get(source.provider or "")
    if not p:
        return SyncResult(ok=False, error_kind="UNSUPPORTED", error="No supported provider configured")
    try:
        return SyncResult(ok=True, fetched=len(p.fetch(source.board_token or "", source.region)))
    except ProviderError as e:
        return SyncResult(ok=False, error_kind=e.kind, error=str(e))


def run_sync(db: Session, source: JobSource) -> SyncResult:
    """Sync one source. Failures are recorded on the source; existing jobs are never deleted on failure."""
    source.last_checked_at = utcnow()
    if source.is_demo:
        source.status, source.last_error = "OK", None
        db.commit()
        return SyncResult(ok=True, error="Demo source: listings come from the dev seed, nothing fetched")
    if not source.enabled:
        db.commit()
        return SyncResult(ok=False, error_kind="DISABLED", error="Source is disabled")
    p = PROVIDERS.get(source.provider or "")
    if not p or not source.company_id:
        source.status, source.last_error = "ERROR", "Source needs a supported provider, board identifier and company"
        db.commit()
        return SyncResult(ok=False, error_kind="UNSUPPORTED", error=source.last_error)
    if not acquire_lock(db, source.id):
        return SyncResult(ok=False, skipped=True, error_kind="IN_PROGRESS", error="A sync is already running for this source")
    try:
        try:
            listings = p.fetch(source.board_token or "", source.region)
        except ProviderError as e:
            db.rollback()
            source.status, source.last_error = "ERROR", f"{e.kind}: {e}"[:500]
            db.commit()
            log.warning("sync %s failed: %s", source.key, source.last_error)
            return SyncResult(ok=False, error_kind=e.kind, error=str(e))
        try:
            r = apply_listings(db, source, listings)
            source.status, source.last_error, source.last_success_at = "OK", None, utcnow()
            source.validated_at = source.validated_at or utcnow()
            source.last_fetched_count, source.last_new_count = r.fetched, r.new
            source.last_updated_count, source.last_expired_count = r.updated, r.expired
            db.commit()
            log.info("sync %s ok: %s", source.key, r.as_dict())
            return r
        except Exception:
            db.rollback()
            log.exception("sync %s database error", source.key)
            source = db.get(JobSource, source.id)
            source.status, source.last_error = "ERROR", "DATABASE: could not store listings"
            db.commit()
            return SyncResult(ok=False, error_kind="DATABASE", error="Could not store listings")
    finally:
        release_lock(db, source.id)


def sync_all(db: Session) -> dict[str, dict]:
    """Sync every enabled, real source; one failure never stops the others."""
    ids = db.scalars(select(JobSource.id).where(JobSource.enabled.is_(True), JobSource.is_demo.is_(False),
                                                JobSource.provider.is_not(None))).all()
    out = {}
    for sid in ids:
        s = db.get(JobSource, sid)
        try:
            out[s.key] = run_sync(db, s).as_dict()
        except Exception as e:  # pragma: no cover - defensive
            db.rollback()
            log.exception("sync %s crashed", sid)
            out[sid] = {"ok": False, "error": type(e).__name__}
    return out
