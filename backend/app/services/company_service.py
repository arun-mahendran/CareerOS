from fastapi import HTTPException
from sqlalchemy import exists, func, or_, select
from sqlalchemy.orm import Session

from app.models import Company, FollowedCompany, Job, JobSource


def _followed(db: Session, user_id: str) -> set[str]:
    return set(db.scalars(select(FollowedCompany.company_id).where(FollowedCompany.user_id == user_id)).all())


def _counts(db: Session) -> dict[str, int]:
    rows = db.execute(select(Job.company_id, func.count()).join(JobSource).where(
        Job.status == "ACTIVE", JobSource.enabled.is_(True), JobSource.is_demo.is_(False)
    ).group_by(Job.company_id)).all()
    return {cid: n for cid, n in rows}


def out(c: Company, counts: dict[str, int], followed: set[str]) -> dict:
    d = {k: getattr(c, k) for k in ("id", "slug", "name", "industry", "headquarters", "size", "description",
                                    "website_url", "careers_url", "logo_url")}
    d["active_jobs"] = counts.get(c.id, 0)
    d["followed"] = c.id in followed
    return d


def list_companies(db: Session, user_id: str, q: str | None = None) -> list[dict]:
    stmt = select(Company).order_by(Company.name)
    if q:
        stmt = stmt.where(or_(Company.name.ilike(f"%{q}%"), Company.industry.ilike(f"%{q}%")))
    counts, f = _counts(db), _followed(db, user_id)
    return [out(c, counts, f) for c in db.scalars(stmt).all()]


def directory_page(db: Session, user_id: str, *, q: str | None, industry: str | None,
                   location: str | None, hiring_now: bool, following: bool, page: int) -> dict:
    active_count = (select(func.count(Job.id)).join(JobSource, JobSource.id == Job.source_id)
                    .where(Job.company_id == Company.id, Job.status == "ACTIVE",
                           JobSource.enabled.is_(True), JobSource.is_demo.is_(False))
                    .correlate(Company).scalar_subquery())
    is_followed = exists(select(FollowedCompany.id).where(
        FollowedCompany.company_id == Company.id, FollowedCompany.user_id == user_id
    ))
    stmt = select(Company.id)
    if industry:
        stmt = stmt.where(Company.industry == industry)
    if location:
        stmt = stmt.where(Company.headquarters == location)
    if hiring_now:
        stmt = stmt.where(active_count > 0)
    if following:
        stmt = stmt.where(is_followed)
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        matching_job = exists(select(Job.id).join(JobSource).where(
            Job.company_id == Company.id, Job.status == "ACTIVE", JobSource.enabled.is_(True),
            JobSource.is_demo.is_(False), or_(Job.title.ilike(pattern), Job.location.ilike(pattern))
        ))
        stmt = stmt.where(or_(Company.name.ilike(pattern), Company.industry.ilike(pattern),
                              Company.headquarters.ilike(pattern), matching_job))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(select(Company, active_count, is_followed).where(Company.id.in_(stmt))
                      .order_by(Company.name, Company.id).offset((page - 1) * 12).limit(12)).all()
    items = [out(c, {c.id: count}, {c.id} if followed else set()) for c, count, followed in rows]
    def options(column):
        return db.scalars(select(column).where(column.is_not(None), column != "", column != "Not specified")
                          .distinct().order_by(column)).all()
    return {"items": items, "total": total, "page": page, "page_size": 12,
            "industries": options(Company.industry), "locations": options(Company.headquarters)}


def get(db: Session, user_id: str, cid: str) -> dict:
    c = db.scalar(select(Company).where(or_(Company.id == cid, Company.slug == cid)))
    if not c:
        raise HTTPException(404, "Company not found")
    active_jobs = db.scalar(select(func.count(Job.id)).join(JobSource).where(
        Job.company_id == c.id, Job.status == "ACTIVE", JobSource.enabled.is_(True), JobSource.is_demo.is_(False)
    )) or 0
    followed = db.scalar(select(exists(select(FollowedCompany.id).where(
        FollowedCompany.company_id == c.id, FollowedCompany.user_id == user_id
    ))))
    return out(c, {c.id: active_jobs}, {c.id} if followed else set())


def follow(db: Session, user_id: str, cid: str, on: bool) -> None:
    c = get(db, user_id, cid)
    row = db.scalar(select(FollowedCompany).where(FollowedCompany.user_id == user_id, FollowedCompany.company_id == c["id"]))
    if on and not row:
        db.add(FollowedCompany(user_id=user_id, company_id=c["id"]))
    elif not on and row:
        db.delete(row)
    db.commit()


def followed(db: Session, user_id: str) -> list[dict]:
    return [c for c in list_companies(db, user_id) if c["followed"]]
