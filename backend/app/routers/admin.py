from datetime import date, datetime, time, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import case, func, select

from app.models import Application, AuditLog, Company, Job, JobSource, PaymentRefund, PaymentTransaction, Profile, Skill, Subscription, User
from app.routers import DB, AdminUser
from app.schemas.company import AdminCompaniesPage, CompanyIn
from app.schemas.job import AdminJobsPage, JobAdminUpdate, SourceAdminOut, SourceCreate, SourceUpdate, SyncResultOut
from app.schemas.skill import AdminRoleCatalogOut
from app.schemas.user import SUPPORTED_TARGET_ROLES
from app.services.skill_service import ROLE_TEMPLATES, normalize_skill
from app.services.subscription_service import is_premium_active

router = APIRouter(prefix="/admin", tags=["Admin"])


def audit(db, actor: User, action: str, entity: str, entity_id: str | None, detail: str | None = None):
    db.add(AuditLog(actor_id=actor.id, action=action, entity=entity, entity_id=entity_id, detail=detail))


def _n(db, model) -> int:
    return db.scalar(select(func.count()).select_from(model)) or 0


@router.get("/payments")
def payments(
    admin: AdminUser,
    db: DB,
    start: date | None = None,
    end: date | None = None,
    payment_status: Literal["PENDING", "SUCCEEDED", "FAILED"] | None = Query(default=None, alias="status"),
    payment_mode: Literal["LIVE", "TEST", "UNCLASSIFIED"] | None = Query(default=None, alias="mode"),
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
):
    if start and end and start > end:
        raise HTTPException(422, "Start date must not be after end date.")

    paid_at = func.coalesce(PaymentTransaction.captured_at, PaymentTransaction.created_at)
    date_conditions = []
    if start:
        date_conditions.append(
            paid_at >= datetime.combine(start, time.min, tzinfo=timezone.utc)
        )
    if end:
        date_conditions.append(
            paid_at < datetime.combine(end + timedelta(days=1), time.min, tzinfo=timezone.utc)
        )
    base_conditions = [
        PaymentTransaction.provider == "razorpay",
        *date_conditions,
    ]

    paid_total = func.coalesce(
        func.sum(case((PaymentTransaction.status == "SUCCEEDED", PaymentTransaction.amount_paise), else_=0)),
        0,
    )
    successful_count = func.coalesce(
        func.sum(case((PaymentTransaction.status == "SUCCEEDED", 1), else_=0)),
        0,
    )
    unsettled_count = func.coalesce(
        func.sum(case((PaymentTransaction.status.in_(("PENDING", "FAILED")), 1), else_=0)),
        0,
    )
    summary_rows = db.execute(
        select(
            PaymentTransaction.mode,
            paid_total,
            successful_count,
            unsettled_count,
        )
        .where(*base_conditions)
        .group_by(PaymentTransaction.mode)
    ).all()
    refund_rows = db.execute(
        select(
            PaymentTransaction.mode,
            func.coalesce(func.sum(PaymentRefund.amount_paise), 0),
        )
        .join(PaymentRefund, PaymentRefund.payment_transaction_id == PaymentTransaction.id)
        .where(
            *base_conditions,
            PaymentTransaction.status == "SUCCEEDED",
            PaymentRefund.status == "processed",
        )
        .group_by(PaymentTransaction.mode)
    ).all()

    mode_summary = {
        mode: {
            "paid_paise": 0,
            "successful_count": 0,
            "failed_pending_count": 0,
            "refunds_paise": 0,
            "net_revenue_paise": 0,
        }
        for mode in ("LIVE", "TEST", "UNCLASSIFIED")
    }
    for row_mode, amount, successes, unsettled in summary_rows:
        summary_mode = row_mode or "UNCLASSIFIED"
        mode_summary[summary_mode]["paid_paise"] = int(amount or 0)
        mode_summary[summary_mode]["successful_count"] = int(successes or 0)
        mode_summary[summary_mode]["failed_pending_count"] = int(unsettled or 0)
    for row_mode, amount in refund_rows:
        summary_mode = row_mode or "UNCLASSIFIED"
        mode_summary[summary_mode]["refunds_paise"] = int(amount or 0)
    for totals in mode_summary.values():
        totals["net_revenue_paise"] = totals["paid_paise"] - totals["refunds_paise"]

    conditions = list(base_conditions)
    if payment_status:
        conditions.append(PaymentTransaction.status == payment_status)
    if payment_mode == "UNCLASSIFIED":
        conditions.append(PaymentTransaction.mode.is_(None))
    elif payment_mode:
        conditions.append(PaymentTransaction.mode == payment_mode)

    total = db.scalar(
        select(func.count())
        .select_from(PaymentTransaction)
        .where(*conditions)
    ) or 0
    records = db.execute(
        select(PaymentTransaction, User.email, Profile.full_name, Subscription)
        .join(User, User.id == PaymentTransaction.user_id)
        .outerjoin(Profile, Profile.user_id == User.id)
        .outerjoin(Subscription, Subscription.user_id == User.id)
        .where(*conditions)
        .order_by(paid_at.desc(), PaymentTransaction.id.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    transaction_ids = [record[0].id for record in records]
    refunds_by_payment: dict[str, list[dict]] = {transaction_id: [] for transaction_id in transaction_ids}
    if transaction_ids:
        refunds = db.scalars(
            select(PaymentRefund)
            .where(PaymentRefund.payment_transaction_id.in_(transaction_ids))
            .order_by(PaymentRefund.created_at.desc())
        ).all()
        for refund in refunds:
            refunds_by_payment[refund.payment_transaction_id].append(
                {
                    "id": refund.provider_refund_id,
                    "amount_paise": refund.amount_paise,
                    "currency": refund.currency,
                    "status": refund.status.upper(),
                    "refunded_at": refund.refunded_at,
                }
            )

    payment_records = []
    for transaction, email, full_name, subscription in records:
        refund_details = refunds_by_payment[transaction.id]
        payment_records.append(
            {
                "id": transaction.id,
                "user_id": transaction.user_id,
                "customer_name": full_name,
                "customer_email": email,
                "amount_paise": transaction.amount_paise,
                "currency": transaction.currency,
                "status": transaction.status,
                "mode": transaction.mode or "UNCLASSIFIED",
                "created_at": transaction.created_at,
                "captured_at": transaction.captured_at,
                "payment_date": transaction.captured_at or transaction.created_at,
                "razorpay_order_id": transaction.provider_order_id,
                "razorpay_payment_id": transaction.provider_payment_id,
                "premium_access": (
                    {
                        "active": is_premium_active(subscription),
                        "plan": subscription.plan,
                        "status": subscription.status,
                        "expires_at": subscription.current_period_end,
                    }
                    if subscription
                    else None
                ),
                "refunds": refund_details,
                "refunded_amount_paise": sum(
                    refund["amount_paise"]
                    for refund in refund_details
                    if refund["status"] == "PROCESSED"
                ),
            }
        )

    return {
        "payments": payment_records,
        "total": total,
        "limit": limit,
        "offset": offset,
        "summary": mode_summary,
        "range": {
            "start": start.isoformat() if start else None,
            "end": end.isoformat() if end else None,
        },
    }


@router.get("/dashboard")
def dashboard(admin: AdminUser, db: DB):
    return {"users": _n(db, User), "companies": _n(db, Company), "jobs": _n(db, Job),
            "applications": _n(db, Application), "sources": _n(db, JobSource),
            "sources_in_error": db.scalar(select(func.count()).where(JobSource.status == "ERROR")) or 0}


@router.get("/users")
def users(admin: AdminUser, db: DB, limit: int = 100, offset: int = 0):
    rows = db.scalars(select(User).order_by(User.created_at.desc()).limit(limit).offset(offset)).all()
    return [{"id": u.id, "email": u.email, "role": u.role.value, "is_active": u.is_active, "created_at": u.created_at,
             "name": u.profile.full_name if u.profile else None,
             "target_role": u.profile.target_role if u.profile else None} for u in rows]


@router.put("/users/{user_id}/active")
def set_active(user_id: str, active: bool, admin: AdminUser, db: DB):
    u = db.get(User, user_id)
    if not u:
        raise HTTPException(404, "User not found")
    if u.id == admin.id:
        raise HTTPException(400, "You cannot disable your own account")
    u.is_active = active
    audit(db, admin, "USER_ACTIVE_SET", "user", u.id, str(active))
    db.commit()
    return {"id": u.id, "is_active": u.is_active}


@router.get("/companies")
def companies(admin: AdminUser, db: DB):
    return db.scalars(select(Company).order_by(Company.name)).all()


@router.get("/companies/page", response_model=AdminCompaniesPage)
def company_page(
    admin: AdminUser,
    db: DB,
    offset: int = Query(default=0, ge=0),
    q: str | None = Query(default=None, max_length=200),
):
    conditions = []
    if q and q.strip():
        search = f"%{q.strip()}%"
        conditions.append(Company.name.ilike(search) | Company.industry.ilike(search))
    total = db.scalar(select(func.count(Company.id)).where(*conditions)) or 0
    items = db.scalars(
        select(Company)
        .where(*conditions)
        .order_by(Company.name.asc(), Company.id.asc())
        .limit(10)
        .offset(offset)
    ).all()
    return {"items": items, "total": total, "limit": 10, "offset": offset}


@router.get("/roles", response_model=AdminRoleCatalogOut)
def role_catalog(admin: AdminUser, db: DB):
    catalog_names = {
        normalize_skill(name)
        for name in db.scalars(select(Skill.name)).all()
    }
    roles = []
    missing_catalog_skills: set[str] = set()
    required_mappings = 0
    preferred_mappings = 0
    for role in sorted(SUPPORTED_TARGET_ROLES):
        template = ROLE_TEMPLATES.get(role, {})
        requirements = []
        for skill, (level, importance, category) in template.items():
            normalized = normalize_skill(skill)
            in_catalog = normalized in catalog_names
            if not in_catalog:
                missing_catalog_skills.add(skill)
            if importance == "REQUIRED":
                required_mappings += 1
            elif importance == "PREFERRED":
                preferred_mappings += 1
            requirements.append({
                "skill": skill,
                "level": level,
                "importance": importance,
                "category": category,
                "in_catalog": in_catalog,
            })
        roles.append({"name": role, "requirements": requirements})
    return {
        "roles": roles,
        "total_roles": len(roles),
        "unique_skills": db.scalar(select(func.count(Skill.id))) or 0,
        "required_mappings": required_mappings,
        "preferred_mappings": preferred_mappings,
        "missing_catalog_skills": sorted(missing_catalog_skills, key=str.casefold),
    }


@router.post("/companies", status_code=201)
def create_company(body: CompanyIn, admin: AdminUser, db: DB):
    c = Company(**body.model_dump())
    db.add(c)
    db.flush()
    audit(db, admin, "COMPANY_CREATED", "company", c.id, c.name)
    db.commit()
    return c


@router.get("/jobs", response_model=AdminJobsPage)
def jobs(
    admin: AdminUser,
    db: DB,
    limit: int = Query(default=25, ge=25, le=100),
    offset: int = Query(default=0, ge=0),
    q: str | None = Query(default=None, max_length=200),
    status: str | None = Query(default=None, min_length=1, max_length=20),
):
    if limit not in (25, 50, 100):
        raise HTTPException(422, "Page size must be 25, 50, or 100.")
    conditions = []
    if q and q.strip():
        search = f"%{q.strip()}%"
        conditions.append((Job.title.ilike(search)) | (Company.name.ilike(search)))
    if status:
        conditions.append(Job.status == status)

    total = db.scalar(
        select(func.count(Job.id))
        .select_from(Job)
        .join(Company, Job.company_id == Company.id)
        .where(*conditions)
    ) or 0
    rows = db.execute(
        select(Job.id, Job.title, Job.status, Job.posted_at, Job.location, Job.official_url, Job.apply_url,
               Company.name, JobSource.name)
        .join(Company, Job.company_id == Company.id)
        .join(JobSource, Job.source_id == JobSource.id)
        .where(*conditions)
        .order_by(Job.posted_at.desc(), Job.id.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    items = [
        {"id": job_id, "title": title, "company": company_name, "status": job_status,
         "source": source_name, "posted_at": posted_at, "location": location,
         "official_url": official_url, "apply_url": apply_url}
        for job_id, title, job_status, posted_at, location, official_url, apply_url, company_name, source_name in rows
    ]
    return {"items": items, "total": total, "limit": limit, "offset": offset}


@router.put("/jobs/{job_id}")
def update_job(job_id: str, body: JobAdminUpdate, admin: AdminUser, db: DB):
    j = db.get(Job, job_id)
    if not j:
        raise HTTPException(404, "Job not found")
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(j, k, v)
    audit(db, admin, "JOB_UPDATED", "job", j.id, body.model_dump_json(exclude_unset=True))
    db.commit()
    return {"id": j.id, "status": j.status, "title": j.title}


def _source_out(db, s: JobSource, *, company_name: str | None = None,
                jobs_n: int | None = None, preloaded: bool = False) -> dict:
    from datetime import timedelta
    from app.utils import utcnow
    started = s.sync_started_at
    if started is not None and started.tzinfo is None:
        from datetime import timezone
        started = started.replace(tzinfo=timezone.utc)
    if jobs_n is None:
        jobs_n = db.scalar(select(func.count()).select_from(Job).where(Job.source_id == s.id, Job.status == "ACTIVE")) or 0
    if not preloaded:
        company_name = s.company.name if s.company else None
    return {**{c: getattr(s, c) for c in SourceAdminOut.model_fields if hasattr(s, c)},
            "company_name": company_name,
            "monitored": bool(s.validated_at and s.enabled and s.status == "OK"),
            "syncing": bool(started and utcnow() - started < timedelta(minutes=15)), "job_count": jobs_n}


def _sources_out(db: DB) -> list[dict]:
    """Load source status and active-job totals in one bounded aggregate query."""
    rows = db.execute(
        select(JobSource, Company.name, func.count(Job.id))
        .outerjoin(Company, Company.id == JobSource.company_id)
        .outerjoin(Job, (Job.source_id == JobSource.id) & (Job.status == "ACTIVE"))
        .group_by(JobSource.id, Company.name)
        .order_by(JobSource.name)
    ).all()
    return [
        _source_out(db, source, company_name=company_name, jobs_n=jobs_n, preloaded=True)
        for source, company_name, jobs_n in rows
    ]


def _get_source(db, source_id: str) -> JobSource:
    s = db.get(JobSource, source_id)
    if not s:
        raise HTTPException(404, "Source not found")
    return s


@router.get("/sources", response_model=list[SourceAdminOut])
@router.get("/job-sources", response_model=list[SourceAdminOut])
def sources(admin: AdminUser, db: DB):
    return _sources_out(db)


@router.post("/job-sources", response_model=SourceAdminOut, status_code=201)
def create_source(body: SourceCreate, admin: AdminUser, db: DB):
    """Register a company board. It stays unverified until a test or sync succeeds against the real API."""
    import re
    from app.services.job_providers import PROVIDERS
    token = body.board_token.strip()
    if db.scalar(select(JobSource).where(JobSource.provider == body.provider, JobSource.board_token == token,
                                         JobSource.region == body.region)):
        raise HTTPException(409, "This board is already registered")
    company = db.get(Company, body.company_id) if body.company_id else None
    if body.company_id and not company:
        raise HTTPException(404, "Company not found")
    if not company:
        if not body.company_name:
            raise HTTPException(422, "Choose an existing company or enter the company name")
        slug = re.sub(r"[^a-z0-9]+", "-", body.company_name.lower()).strip("-")[:110] or token.lower()
        company = db.scalar(select(Company).where(Company.slug == slug))
        if not company:
            company = Company(slug=slug, name=body.company_name.strip(),
                              careers_url=str(body.careers_url) if body.careers_url else None)
            db.add(company)
            db.flush()
    p = PROVIDERS[body.provider]
    s = JobSource(key=f"{body.provider}-{body.region}-{token}".lower()[:80], name=f"{company.name} · {p.label}",
                  kind="ATS", is_demo=False, enabled=body.enabled, status="UNVERIFIED", provider=body.provider,
                  board_token=token, region=body.region, company_id=company.id,
                  careers_url=str(body.careers_url) if body.careers_url else company.careers_url)
    db.add(s)
    db.flush()
    audit(db, admin, "SOURCE_CREATED", "job_source", s.id, s.key)
    db.commit()
    return _source_out(db, s)


@router.put("/sources/{source_id}", response_model=SourceAdminOut)
@router.put("/job-sources/{source_id}", response_model=SourceAdminOut)
def update_source(source_id: str, body: SourceUpdate, admin: AdminUser, db: DB):
    s = _get_source(db, source_id)
    data = body.model_dump(exclude_unset=True)
    if s.is_demo and set(data) - {"enabled"}:
        raise HTTPException(400, "Demo source configuration cannot be edited")
    for k, v in data.items():
        if v is None and k != "enabled":
            continue
        setattr(s, k, str(v) if k == "careers_url" else v)
    if {"board_token", "region"} & set(data):
        s.validated_at, s.status, s.last_error = None, "UNVERIFIED", None  # re-validate a changed board
    audit(db, admin, "SOURCE_UPDATED", "job_source", s.id, body.model_dump_json(exclude_unset=True))
    db.commit()
    return _source_out(db, s)


@router.post("/job-sources/{source_id}/test", response_model=SyncResultOut)
def test_source(source_id: str, admin: AdminUser, db: DB):
    """Fetch and parse the live board without storing jobs."""
    from app.services.job_sources import test_source as run_test
    from app.utils import utcnow
    s = _get_source(db, source_id)
    if s.is_demo:
        raise HTTPException(400, "Demo source has no live board to test")
    r = run_test(s)
    s.last_checked_at = utcnow()
    if r.ok:
        s.validated_at = s.validated_at or utcnow()
        if s.status in ("UNVERIFIED", "IDLE"):
            s.status = "IDLE"
    else:
        s.last_error = f"{r.error_kind}: {r.error}"[:500]
        if not s.validated_at:
            s.status = "ERROR"
    audit(db, admin, "SOURCE_TESTED", "job_source", s.id, "ok" if r.ok else r.error_kind)
    db.commit()
    return r.as_dict()


@router.post("/sources/{source_id}/sync", response_model=SyncResultOut)
@router.post("/job-sources/{source_id}/sync", response_model=SyncResultOut)
def sync_source(source_id: str, admin: AdminUser, db: DB):
    from app.services.job_sources import run_sync
    s = _get_source(db, source_id)
    r = run_sync(db, s)
    audit(db, admin, "SOURCE_SYNC", "job_source", s.id, "ok" if r.ok else (r.error_kind or "error"))
    db.commit()
    if r.skipped:
        raise HTTPException(409, r.error or "A sync is already running")
    return r.as_dict()


@router.post("/job-sources/sync-all")
def sync_all_sources(admin: AdminUser, db: DB):
    from app.services.job_sources import sync_all
    results = sync_all(db)
    audit(db, admin, "SOURCE_SYNC_ALL", "job_source", None, f"{len(results)} sources")
    db.commit()
    return results


@router.delete("/job-sources/{source_id}")
def delete_source(source_id: str, admin: AdminUser, db: DB):
    """Remove a source and its listings. Applications, resumes and skill ratings that
    referenced those jobs keep their rows — their job link is cleared (SET NULL)."""
    from datetime import timedelta, timezone
    from app.utils import utcnow
    s = _get_source(db, source_id)
    started = s.sync_started_at
    if started is not None:
        if started.tzinfo is None:
            started = started.replace(tzinfo=timezone.utc)
        if utcnow() - started < timedelta(minutes=15):
            raise HTTPException(409, "A sync is running for this source — try again when it finishes")
    jobs = db.scalars(select(Job).where(Job.source_id == s.id)).all()
    for j in jobs:
        db.delete(j)  # job_skills cascade; applications/resumes/skill ratings SET NULL at the DB
    key, sid = s.key, s.id
    db.delete(s)
    audit(db, admin, "SOURCE_DELETED", "job_source", sid, f"{key} · {len(jobs)} jobs removed")
    db.commit()
    return {"deleted": True, "jobs_removed": len(jobs)}


@router.get("/audit-logs")
def audit_logs(admin: AdminUser, db: DB, limit: int = 200):
    rows = db.scalars(select(AuditLog).order_by(AuditLog.created_at.desc()).limit(limit)).all()
    return [{"id": a.id, "actor_id": a.actor_id, "action": a.action, "entity": a.entity, "entity_id": a.entity_id,
             "detail": a.detail, "created_at": a.created_at} for a in rows]
