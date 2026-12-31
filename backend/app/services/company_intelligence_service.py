"""Current company hiring signals from candidate-visible job listings."""

from datetime import timedelta

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.models import Job, JobSource, JobSkill, Skill
from app.services import company_service
from app.services.job_providers import VERIFIED_PUBLICATION_PROVIDERS
from app.utils import utcnow


# These are UI groupings over the canonical category values already in `skills.category`.
# Ambiguous `Core` entries remain available under All and exact category filters.
TECHNICAL_SKILL_CATEGORIES = frozenset({
    "APIs and Architecture", "Cloud and DevOps", "Computer Science", "Data and AI",
    "Data and Messaging", "Databases", "Developer Tools", "Frameworks", "Languages", "Quality",
})
PROFESSIONAL_SKILL_CATEGORIES = frozenset({"Product", "Supporting Skills"})
_PROVIDER_LABELS = {"greenhouse": "Greenhouse", "ashby": "Ashby", "lever": "Lever"}


def _jobs(company_id: str):
    return (select(Job).join(JobSource, JobSource.id == Job.source_id)
            .where(Job.company_id == company_id, Job.status == "ACTIVE",
                   JobSource.enabled.is_(True), JobSource.is_demo.is_(False)))


def _distribution(db: Session, company_id: str, expression) -> dict:
    label = func.coalesce(func.nullif(func.trim(expression), ""), "Unknown")
    rows = db.execute(_jobs(company_id).with_only_columns(label, func.count())
                      .group_by(label).order_by(func.count().desc(), label)).all()
    total = sum(n for _, n in rows)
    unknown = sum(n for name, n in rows if name in {"Unknown", "Not specified"})
    known_rows = [(name, n) for name, n in rows if name not in {"Unknown", "Not specified"}]
    items = [{"name": name, "count": n} for name, n in known_rows[:8]]
    remainder = sum(n for _, n in known_rows[8:])
    if remainder:
        items.append({"name": "Other", "count": remainder})
    if unknown:
        items.append({"name": "Unknown", "count": unknown})
    return {"items": items, "known": total - unknown, "total": total}


def get(db: Session, user_id: str, company_id: str) -> dict:
    company = company_service.get(db, user_id, company_id)
    company_id = company["id"]
    today = utcnow()
    verified = (Job.posted_at_known.is_(True),
                JobSource.provider.in_(VERIFIED_PUBLICATION_PROVIDERS), Job.posted_at <= today)
    location_name = func.nullif(func.trim(Job.location), "")
    department_name = func.nullif(func.trim(Job.department), "")
    metrics = db.execute(_jobs(company_id).with_only_columns(
        func.count(),
        func.count(func.distinct(case((location_name.notin_(("Not specified", "Unknown")), location_name)))),
        func.count(func.distinct(case((department_name.notin_(("Not specified", "Unknown")), department_name)))),
        func.count().filter(*verified),
        func.count().filter(*verified, Job.posted_at >= today - timedelta(days=30)),
    )).one()
    last_sync = db.scalar(select(func.max(JobSource.last_success_at)).where(
        JobSource.company_id == company_id, JobSource.enabled.is_(True), JobSource.is_demo.is_(False)))
    configured_sources = db.execute(
        select(JobSource.provider, JobSource.name)
        .where(JobSource.company_id == company_id, JobSource.enabled.is_(True), JobSource.is_demo.is_(False))
        .distinct()
        .order_by(JobSource.provider, JobSource.name)
    ).all()
    job_sources = sorted({
        _PROVIDER_LABELS.get(provider.casefold(), provider) if provider else name
        for provider, name in configured_sources
        if (provider and provider.strip()) or (name and name.strip())
    }, key=str.casefold)
    mode = case(
        (Job.work_mode.in_(("Remote", "Hybrid", "On-site")), Job.work_mode),
        else_="Unknown",
    )
    employment = case(
        (func.lower(func.trim(Job.employment_type)).in_(("full time", "full-time")), "Full-time"),
        (func.lower(func.trim(Job.employment_type)).in_(("part time", "part-time")), "Part-time"),
        else_=Job.employment_type,
    )
    activity = db.execute(_jobs(company_id).with_only_columns(
        func.date(Job.posted_at), func.count()).where(
            *verified, Job.posted_at >= today - timedelta(days=30)
        ).group_by(func.date(Job.posted_at)).order_by(func.date(Job.posted_at))).all()
    return {
        "company": company,
        "open_positions": metrics[0], "hiring_locations": metrics[1],
        "hiring_departments": metrics[2], "verified_posting_coverage": metrics[3],
        "recently_posted": metrics[4], "last_successful_sync": last_sync,
        "job_sources": job_sources,
        "departments": _distribution(db, company_id, Job.department),
        "locations": _distribution(db, company_id, Job.location),
        "work_arrangements": _distribution(db, company_id, mode),
        "employment_types": _distribution(db, company_id, employment),
        "posting_activity": [{"date": str(day), "count": count} for day, count in activity],
    }


def skill_demand(db: Session, company_id: str, *, query: str | None, category: str | None,
                 department: str | None, page: int, page_size: int) -> dict:
    scope = _jobs(company_id)
    if department:
        scope = scope.where(Job.department == department)
    counts = dict(db.execute(scope.with_only_columns(
        Job.skill_extraction_status, func.count()).group_by(Job.skill_extraction_status)).all())
    eligible = sum(counts.values())
    analyzed = counts.get("ANALYZED", 0)
    insufficient = counts.get("INSUFFICIENT", 0)
    failed = counts.get("FAILED", 0)
    awaiting = eligible - analyzed - insufficient - failed
    grouped = (select(Skill.id, Skill.name, Skill.category, func.count(func.distinct(Job.id)).label("jobs"))
               .select_from(Job).join(JobSource, JobSource.id == Job.source_id)
               .join(JobSkill, JobSkill.job_id == Job.id).join(Skill, Skill.id == JobSkill.skill_id)
               .where(Job.company_id == company_id, Job.status == "ACTIVE", JobSource.enabled.is_(True),
                      JobSource.is_demo.is_(False), Job.skill_extraction_status == "ANALYZED",
                      JobSkill.origin == "extracted"))
    if query:
        grouped = grouped.where(Skill.name.ilike(f"%{query.strip()}%"))
    if category == "__technical__":
        grouped = grouped.where(Skill.category.in_(TECHNICAL_SKILL_CATEGORIES))
    elif category == "__professional__":
        grouped = grouped.where(Skill.category.in_(PROFESSIONAL_SKILL_CATEGORIES))
    elif category:
        grouped = grouped.where(Skill.category == category)
    if department:
        grouped = grouped.where(Job.department == department)
    grouped = grouped.group_by(Skill.id, Skill.name, Skill.category)
    total = db.scalar(select(func.count()).select_from(grouped.subquery())) or 0
    def item(row):
        return {"skill_id": row[0], "skill": row[1], "category": row[2], "jobs_requesting": row[3],
                "demand_percent": round(100 * row[3] / analyzed, 1) if analyzed else 0.0}
    rows = db.execute(grouped.order_by(func.count(func.distinct(Job.id)).desc(), Skill.name)
                      .offset((page - 1) * page_size).limit(page_size)).all()
    tops = rows[:10] if page == 1 and page_size >= 10 else db.execute(
        grouped.order_by(func.count(func.distinct(Job.id)).desc(), Skill.name).limit(10)
    ).all()
    categories = db.scalars(select(Skill.category).join(JobSkill, JobSkill.skill_id == Skill.id)
                            .join(Job, Job.id == JobSkill.job_id).join(JobSource, JobSource.id == Job.source_id).where(
                                Job.company_id == company_id, Job.status == "ACTIVE", JobSource.enabled.is_(True),
                                JobSource.is_demo.is_(False), Job.skill_extraction_status == "ANALYZED",
                                JobSkill.origin == "extracted"
                            ).distinct().order_by(Skill.category)).all()
    departments = db.scalars(select(Job.department).join(JobSource, JobSource.id == Job.source_id).where(
        Job.company_id == company_id, Job.status == "ACTIVE", JobSource.enabled.is_(True),
        JobSource.is_demo.is_(False), Job.department.is_not(None), Job.department != ""
    ).distinct().order_by(Job.department)).all()
    unique = db.scalar(select(func.count(func.distinct(JobSkill.skill_id))).select_from(JobSkill)
                      .join(Job).join(JobSource).where(Job.company_id == company_id, Job.status == "ACTIVE",
                                       JobSource.enabled.is_(True), JobSource.is_demo.is_(False),
                                       Job.skill_extraction_status == "ANALYZED", JobSkill.origin == "extracted",
                                       *((Job.department == department,) if department else ()))) or 0
    return {"eligible_jobs": eligible, "analyzed_jobs": analyzed, "insufficient_jobs": insufficient,
            "awaiting_jobs": awaiting, "failed_jobs": failed,
            "extraction_coverage_percent": round(100 * analyzed / eligible, 1) if eligible else 0.0,
            "unique_skills": unique, "items": [item(r) for r in rows], "total": total,
            "page": page, "page_size": page_size, "categories": categories,
            "departments": departments, "top_skills": [item(r) for r in tops]}
