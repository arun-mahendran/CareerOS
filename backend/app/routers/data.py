"""Owner-scoped workspace endpoints used by the CareerOS screens.

    GET    /api/v1/data/{resource}?eq.<col>=<v>&order=<col>.asc|desc&limit=n   list own rows
    POST   /api/v1/data/{resource}            {"rows": [...]}                    create
    PUT    /api/v1/data/{resource}            {"rows": [...], "on_conflict"}     create-or-update (upsert)
    PATCH  /api/v1/data/{resource}?eq...      {...fields}                        update own matching rows
    DELETE /api/v1/data/{resource}?eq...                                         delete own matching rows

`user_id` is ALWAYS taken from the signed-in session. Any user_id / id supplied by the client for ownership is
ignored, so one user can never read or change another user's records. Only whitelisted columns are writable.
"""

from datetime import date, datetime
import json
import time
from collections import defaultdict, deque
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Body, File, HTTPException, Request, UploadFile, status
from sqlalchemy import asc, delete, desc, func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError

from app.models import (
    InterviewSession, LearningProgress, Profile, ResumeDocument, RoadmapPreference, RoadmapProgress, RoadmapStudyLog,
    SkillRating, TrackedApplication,
)
from app.routers import DB, CurrentUser
from app.schemas.user import SUPPORTED_TARGET_ROLES
from app.services.resume_import_service import MAX_FILE_BYTES, ResumeImportError, parse_resume
from app.utils import utcnow

router = APIRouter(prefix="/data", tags=["Workspace data"])
_resume_import_attempts: dict[str, deque[float]] = defaultdict(deque)
_IMPORT_LIMIT = 6
_IMPORT_WINDOW_SECONDS = 60


def _check_resume_import_rate(user_id: str) -> None:
    now = time.monotonic()
    attempts = _resume_import_attempts[user_id]
    while attempts and now - attempts[0] >= _IMPORT_WINDOW_SECONDS:
        attempts.popleft()
    if len(attempts) >= _IMPORT_LIMIT:
        raise HTTPException(429, "Too many resume imports. Please try again in a minute.")
    attempts.append(now)


@router.post("/resumes/import/parse")
async def parse_resume_upload(request: Request, user: CurrentUser, upload: UploadFile = File(...)):
    _check_resume_import_rate(user.id)
    try:
        content_length = request.headers.get("content-length")
        if content_length and content_length.isdigit() and int(content_length) > MAX_FILE_BYTES + 64 * 1024:
            raise HTTPException(413, "The file is larger than the 3 MB limit.")
        if upload.size is not None and upload.size > MAX_FILE_BYTES:
            raise HTTPException(413, "The file is larger than the 3 MB limit.")
        payload = await upload.read(MAX_FILE_BYTES + 1)
        if len(payload) > MAX_FILE_BYTES:
            raise HTTPException(413, "The file is larger than the 3 MB limit.")
        try:
            parsed = await parse_resume(payload, upload.filename or "")
        except ResumeImportError as exc:
            raise HTTPException(422, str(exc)) from None
        return {"data": parsed.data, "warnings": parsed.warnings, "unmapped_content": parsed.unmapped_content}
    finally:
        await upload.close()


@router.post("/resumes/import/save", status_code=status.HTTP_201_CREATED)
def save_imported_resume(user: CurrentUser, db: DB, body: dict = Body(...)):
    """Create only after review; the client UUID makes retries idempotent per owner."""
    try:
        request_id = str(UUID(str(body.get("id", ""))))
    except (ValueError, TypeError, AttributeError):
        raise HTTPException(422, "Invalid import request.") from None
    existing = db.scalar(select(ResumeDocument).where(ResumeDocument.id == request_id))
    if existing:
        if existing.user_id != user.id:
            raise HTTPException(409, "This import request cannot be used.")
        return [_row(existing)]
    raw_data = body.get("data")
    if not isinstance(raw_data, dict) or len(json.dumps(raw_data, ensure_ascii=False)) > 300_000:
        raise HTTPException(422, "The imported resume content is invalid or too large.")
    role = body.get("target_role")
    if role is not None and (not isinstance(role, str) or len(role) > 160):
        raise HTTPException(422, "Target role is invalid.")
    role = role.strip() or None if isinstance(role, str) else None
    _lock_resume_names(db, user.id)
    title = _next_resume_title(db, user.id, role)
    values = _clean("resumes", {"title": title, "target_role": role, "template": "ats", "target_job_id": None, "data": raw_data}, ResumeDocument, RESOURCES["resumes"][1])
    obj = ResumeDocument(**values, id=request_id, user_id=user.id)
    db.add(obj)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = db.scalar(select(ResumeDocument).where(ResumeDocument.id == request_id, ResumeDocument.user_id == user.id))
        if existing:
            return [_row(existing)]
        raise HTTPException(409, "This resume could not be saved. Please try again.") from None
    db.refresh(obj)
    return [_row(obj)]


def _normalized_resume_title(value: Any) -> str:
    if not isinstance(value, str):
        raise HTTPException(422, "Resume name is required")
    title = value.strip()
    if not title or len(title) > 200:
        raise HTTPException(422, "Resume name must be between 1 and 200 characters")
    return title


def _next_resume_title(db: DB, user_id: str, role: str | None) -> str:
    base = f"{role.strip()} Resume" if role and role.strip() else "My Resume"
    if not _duplicate_resume_name(db, user_id, base):
        return base
    suffix = 2
    while _duplicate_resume_name(db, user_id, f"{base} ({suffix})"):
        suffix += 1
    return f"{base} ({suffix})"


def _lock_resume_names(db: DB, user_id: str) -> None:
    # Transaction-scoped, per-user lock: concurrent creates serialize without a schema change.
    if db.bind and db.bind.dialect.name == "postgresql":
        db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(user_id, 72419))))


def _resume_family_id(resume: ResumeDocument) -> str:
    studio = (resume.data or {}).get("studio")
    return str(studio.get("sourceResumeId") or resume.id) if isinstance(studio, dict) else str(resume.id)


def _duplicate_resume_name(
    db: DB,
    user_id: str,
    title: str,
    *,
    exclude: ResumeDocument | None = None,
    family_id: str | None = None,
) -> bool:
    family_id = family_id or (_resume_family_id(exclude) if exclude else None)
    rows = db.scalars(select(ResumeDocument).where(
        ResumeDocument.user_id == user_id,
        func.lower(func.trim(ResumeDocument.title)) == title.lower(),
    ))
    return any(family_id is None or _resume_family_id(row) != family_id for row in rows)


def _created_resume_family(db: DB, user_id: str, values: dict) -> str | None:
    studio = (values.get("data") or {}).get("studio")
    source_id = studio.get("sourceResumeId") if isinstance(studio, dict) else None
    if not source_id:
        return None
    source = db.scalar(select(ResumeDocument).where(
        ResumeDocument.id == source_id,
        ResumeDocument.user_id == user_id,
    ))
    if source is None:
        raise HTTPException(404, "Source resume not found")
    return _resume_family_id(source)


# resource -> (model, writable columns, conflict key columns for upsert)
RESOURCES: dict[str, tuple[Any, set[str], list[str]]] = {
    "resumes": (ResumeDocument, {"title", "target_role", "template", "target_job_id", "data"}, ["id"]),
    "saved_jobs": (TrackedApplication, {
        "job_id", "status", "company", "title", "location", "job_type", "job_url", "career_url", "salary", "notes",
        "applied_on", "follow_up_on", "follow_up_done", "follow_up_note", "interview_at", "resume_id", "history"},
        ["user_id", "job_id"]),
    "roadmap_progress": (RoadmapProgress, {"step_id", "status", "completed_at", "minutes_logged"}, ["user_id", "step_id"]),
    "roadmap_preferences": (RoadmapPreference, {"weekly_hours", "pace", "skill_level", "target_date", "priority_skills"}, ["user_id"]),
    "roadmap_study_logs": (RoadmapStudyLog, {"step_id", "minutes", "logged_on"}, ["id"]),
    "user_skills": (SkillRating, {"skill", "level", "source"}, ["user_id", "skill"]),
    "learning_resource_progress": (LearningProgress, {"resource_url", "saved", "status", "completed_at"}, ["user_id", "resource_url"]),
    "interview_sessions": (InterviewSession, {
        "interview_type", "target_role", "company", "job_id", "difficulty", "practice_mode", "questions", "answers",
        "feedback", "status", "current_index"}, ["id"]),
}

ENUMS = {
    ("saved_jobs", "status"): {"saved", "applied", "assessment", "interviewing", "offer", "rejected", "withdrawn"},
    ("roadmap_progress", "status"): {"in_progress", "completed", "skipped"},
    ("roadmap_preferences", "pace"): {"relaxed", "steady", "intensive"},
    ("roadmap_preferences", "skill_level"): {"beginner", "intermediate", "advanced"},
    ("learning_resource_progress", "status"): {"not_started", "in_progress", "completed"},
    ("interview_sessions", "interview_type"): {"technical", "hr", "role", "company"},
    ("interview_sessions", "practice_mode"): {"guided", "mock"},
    ("interview_sessions", "status"): {"in_progress", "completed"},
    ("user_skills", "source"): {"self", "assessment", "project"},
}


def _resource(name: str):
    if name not in RESOURCES:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown resource")
    return RESOURCES[name]


def _coerce(model, col: str, value):
    if value is None:
        return None
    py = getattr(model, col).type.python_type
    try:
        if py is datetime and isinstance(value, str):
            return datetime.fromisoformat(value.replace("Z", "+00:00"))
        if py is date and isinstance(value, str):
            return date.fromisoformat(value[:10])
        if py is int and not isinstance(value, bool):
            return int(value)
        if py is bool and isinstance(value, str):
            return value.lower() == "true"
    except (ValueError, TypeError):
        raise HTTPException(422, f"Invalid value for {col}")
    return value


def _clean(name: str, row: dict, model, writable: set[str]) -> dict:
    out = {}
    for k, v in row.items():
        if k not in writable:
            continue  # user_id, id, timestamps and unknown fields are ignored
        if (name, k) in ENUMS and v is not None and v not in ENUMS[(name, k)]:
            raise HTTPException(422, f"Invalid value for {k}")
        out[k] = _coerce(model, k, v)
    if name == "user_skills" and "level" in out and not 0 <= out["level"] <= 4:
        raise HTTPException(422, "Skill level must be between 0 and 4")
    if name == "roadmap_study_logs" and "minutes" in out and not 1 <= out["minutes"] <= 1440:
        raise HTTPException(422, "Minutes must be between 1 and 1440")
    return out


def _filters(request: Request, model) -> list:
    conds = []
    for key, val in request.query_params.items():
        if not key.startswith("eq."):
            continue
        col = key[3:]
        if col == "user_id" or not hasattr(model, col):
            continue
        conds.append(getattr(model, col) == _coerce(model, col, val))
    return conds


def _row(obj) -> dict:
    out = {}
    for c in obj.__table__.columns:
        v = getattr(obj, c.key)
        out[c.key] = v.isoformat() if isinstance(v, (datetime, date)) else v
    return out


def _profile_row(user) -> dict:
    p = user.profile
    return {"id": user.id, "full_name": p.full_name if p else None, "target_role": p.target_role if p else None,
            "onboarded": p.onboarded if p else False}


# ---------- profile (special-cased: one row per user) ----------
@router.get("/profiles")
def get_profile(user: CurrentUser):
    return [_profile_row(user)]


@router.patch("/profiles")
def patch_profile(user: CurrentUser, db: DB, body: dict = Body(...)):
    p = user.profile or Profile(user_id=user.id, full_name="")
    if "full_name" in body:
        p.full_name = (body["full_name"] or "")[:160]
    if "onboarded" in body:
        raise HTTPException(422, "Onboarding status is managed by the onboarding endpoint")
    if "target_role" in body:
        target_role = body["target_role"]
        if not isinstance(target_role, str) or target_role not in SUPPORTED_TARGET_ROLES:
            raise HTTPException(422, "Choose a supported target role")
        p.target_role = target_role
    db.add(p)
    db.commit()
    db.refresh(user)
    return [_profile_row(user)]


# ---------- generic owner-scoped resources ----------
@router.get("/{name}")
def list_rows(name: str, request: Request, user: CurrentUser, db: DB):
    model, _, _ = _resource(name)
    q = select(model).where(model.user_id == user.id, *_filters(request, model))
    order = request.query_params.get("order")
    if order:
        col, _, direction = order.partition(".")
        if hasattr(model, col):
            q = q.order_by(desc(getattr(model, col)) if direction == "desc" else asc(getattr(model, col)))
    limit = request.query_params.get("limit")
    q = q.limit(min(int(limit), 500) if limit and limit.isdigit() else 500)
    return [_row(r) for r in db.scalars(q)]


@router.post("/{name}", status_code=status.HTTP_201_CREATED)
def create_rows(name: str, user: CurrentUser, db: DB, body: dict = Body(...)):
    model, writable, _ = _resource(name)
    created = []
    if name == "resumes":
        _lock_resume_names(db, user.id)
    for raw in body.get("rows", [])[:200]:
        values = dict(raw)
        auto_name = name == "resumes" and values.pop("auto_name", False) is True
        if name == "resumes":
            title = _next_resume_title(db, user.id, values.get("target_role")) if auto_name else _normalized_resume_title(values.get("title"))
            family_id = _created_resume_family(db, user.id, values)
            if _duplicate_resume_name(db, user.id, title, family_id=family_id):
                raise HTTPException(409, "A resume with this name already exists. Please choose a different name.")
            values["title"] = title
        obj = model(**_clean(name, values, model, writable), user_id=user.id)
        db.add(obj)
        created.append(obj)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "This already exists.")
    for o in created:
        db.refresh(o)
    return [_row(o) for o in created]


@router.put("/{name}")
def upsert_rows(name: str, user: CurrentUser, db: DB, body: dict = Body(...)):
    model, writable, key = _resource(name)
    if key == ["id"]:
        raise HTTPException(400, "Use POST to create and PATCH to update this resource")
    out = []
    for raw in body.get("rows", [])[:200]:
        values = {**_clean(name, raw, model, writable), "user_id": user.id}
        if hasattr(model, "updated_at"):
            values["updated_at"] = utcnow()
        missing = [k for k in key if k not in values]
        if missing:
            raise HTTPException(422, f"Missing {', '.join(missing)}")
        update = {k: v for k, v in values.items() if k not in key}
        stmt = pg_insert(model).values(**values)
        stmt = stmt.on_conflict_do_update(index_elements=key, set_=update) if update else stmt.on_conflict_do_nothing()
        db.execute(stmt.returning(*model.__table__.columns))
        out.append(values)
    db.commit()
    return [{k: (v.isoformat() if isinstance(v, (datetime, date)) else v) for k, v in r.items()} for r in out]


@router.patch("/{name}")
def update_rows(name: str, request: Request, user: CurrentUser, db: DB, body: dict = Body(...)):
    model, writable, _ = _resource(name)
    conds = _filters(request, model)
    if not conds:
        raise HTTPException(400, "A filter is required")
    values = _clean(name, body, model, writable)
    if name == "resumes" and "title" in values:
        values["title"] = _normalized_resume_title(values["title"])
        _lock_resume_names(db, user.id)
    rows = list(db.scalars(select(model).where(model.user_id == user.id, *conds)))
    if name == "resumes" and "title" in values:
        if not rows:
            raise HTTPException(404, "Resume not found")
        if _duplicate_resume_name(db, user.id, values["title"], exclude=rows[0]):
            raise HTTPException(409, "A resume with this name already exists. Please choose a different name.")
    for r in rows:
        for k, v in values.items():
            setattr(r, k, v)
        if hasattr(r, "updated_at"):
            r.updated_at = utcnow()
    db.commit()
    return [_row(r) for r in rows]


@router.delete("/{name}", status_code=status.HTTP_204_NO_CONTENT)
def delete_rows(name: str, request: Request, user: CurrentUser, db: DB):
    model, _, _ = _resource(name)
    conds = _filters(request, model)
    if not conds:
        raise HTTPException(400, "A filter is required")
    db.execute(delete(model).where(model.user_id == user.id, *conds))
    db.commit()
