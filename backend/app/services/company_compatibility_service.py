"""Deterministic, owner-scoped compatibility between a candidate and one company."""
from __future__ import annotations

import math
import re
from collections import defaultdict

from sqlalchemy import and_, select
from sqlalchemy.orm import Session

from app.models import Company, Job, JobSkill, JobSource, Profile, Skill, SkillRating
from app.services.skill_service import ROLE_TEMPLATES, classify, normalize_skill

_LEVEL_LABELS = ("Unfamiliar", "Beginner", "Intermediate", "Advanced", "Expert")
_MIN_RANK_REQUIREMENTS = 3
_MIN_RANK_ASSESSMENT_COVERAGE = 50.0
_ROLE_DEPARTMENTS = {
    "Frontend Engineer": ("engineering", "software", "development"),
    "Backend Engineer": ("engineering", "software", "development"),
    "Backend Developer": ("engineering", "software", "development"),
    "Java Full Stack Developer": ("engineering", "software", "development"),
    "Python Developer": ("engineering", "software", "development"),
    "Data Analyst": ("analytics", "data", "business intelligence"),
    "Data Engineer": ("data engineering", "data platform", "data"),
}


def _tokens(value: str | None) -> str:
    return " ".join(re.findall(r"[a-z0-9]+", (value or "").casefold()))


def _title_aliases(role: str) -> tuple[str, ...]:
    aliases = {role}
    for prefix in ("Frontend", "Backend"):
        if role.startswith(prefix):
            remainder = role[len(prefix):]
            aliases.update({f"Front End{remainder}" if prefix == "Frontend" else f"Back End{remainder}"})
    return tuple(sorted({_tokens(alias) for alias in aliases if _tokens(alias)}))


def _contains_phrase(value: str | None, phrase: str) -> bool:
    normalized = _tokens(value)
    return bool(normalized) and f" {phrase} " in f" {normalized} "


def _target_status(level: int | None, requirement: int | None) -> str:
    if level is None:
        return "NOT_ASSESSED"
    if level == 0:
        return "MISSING"
    if requirement is None or requirement <= 0:
        return "UNSPECIFIED"
    return "ON_TARGET" if classify(level * 25, requirement) == "STRONG" else "BELOW_TARGET"


def _importance(value: str | None) -> str:
    key = (value or "").upper()
    return key if key in {"REQUIRED", "PREFERRED"} else "UNSPECIFIED"


def _skill_payload(
    name: str,
    category: str,
    candidate_level: int | None,
    *,
    requirement_level: int | None = None,
    importance: str = "UNSPECIFIED",
    jobs_requesting: int = 1,
    required_jobs: int = 0,
    preferred_jobs: int = 0,
    role_template_importance: str | None = None,
) -> dict:
    if candidate_level is None:
        group = "not_assessed_skills"
        label = "Not assessed"
        explanation = "No completed assessment is saved for this skill."
    elif candidate_level == 0:
        group = "missing_skills"
        label = _LEVEL_LABELS[0]
        explanation = "Your assessment marks this skill as unfamiliar."
    else:
        group = "matched_skills"
        label = _LEVEL_LABELS[candidate_level]
        explanation = "This skill is present in your assessed profile; it does not imply a target level is met."
    target = _target_status(candidate_level, requirement_level)
    if target == "ON_TARGET":
        explanation = f"Rated {label}; meets the listing's stated target level."
    elif target == "BELOW_TARGET":
        explanation = f"Rated {label}; below the listing's stated target level."
    elif target == "UNSPECIFIED" and candidate_level is not None and candidate_level > 0:
        explanation = f"Rated {label}; the listing does not specify a proficiency target."
    return {
        "skill": name, "category": category, "candidate_level": candidate_level,
        "candidate_level_label": label, "requirement_level": requirement_level,
        "importance": importance, "target_status": target, "jobs_requesting": jobs_requesting,
        "required_jobs": required_jobs, "preferred_jobs": preferred_jobs,
        "role_template_importance": role_template_importance, "explanation": explanation,
        "_group": group,
    }


def _empty(status: str, target_role: str | None, page: int, page_size: int) -> dict:
    return {
        "status": status, "target_role": target_role, "relevant_opportunities": 0,
        "matched_skills": [], "missing_skills": [], "not_assessed_skills": [],
        "skill_count": 0, "assessed_skill_count": 0, "assessment_coverage_percent": 0.0,
        "limited_data_opportunities": 0, "opportunities": [], "total": 0, "page": page,
        "page_size": page_size, "priority_missing_skills": [], "priority_not_assessed_skills": [],
        "ranking_method": "Role-title or department-and-template-skill relevance; then sufficient listing and assessment data, profile skill presence, and assessment coverage. This is not a hiring probability or employer ATS score.",
    }


def get_compatibility(db: Session, user_id: str, company_id: str, *, page: int, page_size: int) -> dict:
    """Return only the current user's compatibility data for one existing company."""
    company = db.get(Company, company_id)
    if company is None:
        from fastapi import HTTPException

        raise HTTPException(404, "Company not found")

    target_role = db.scalar(select(Profile.target_role).where(Profile.user_id == user_id))
    if not target_role:
        return _empty("NO_TARGET_ROLE", None, page, page_size)
    template = ROLE_TEMPLATES.get(target_role)
    if template is None:
        return _empty("UNSUPPORTED_ROLE", target_role, page, page_size)

    template_by_key = {normalize_skill(name): (values[1], values[0]) for name, values in template.items()}
    template_skill_keys = set(template_by_key)
    assessment_rows = db.scalars(select(SkillRating).where(SkillRating.user_id == user_id)).all()
    assessments = {normalize_skill(row.skill): row.level for row in assessment_rows}

    # One company-scoped joined query replaces per-job relationship lookups. Job descriptions
    # are deliberately not re-extracted here; compatibility uses the persisted mappings only.
    statement = (
        select(
            Job.id, Job.title, Job.location, Job.work_mode, Job.level, Job.department,
            Job.skill_extraction_status, Job.first_seen_at,
            JobSkill.skill_id, Skill.name, Skill.category, JobSkill.required_level,
            JobSkill.importance, JobSkill.origin,
        )
        .join(JobSource, JobSource.id == Job.source_id)
        .outerjoin(
            JobSkill,
            and_(
                JobSkill.job_id == Job.id,
                JobSkill.origin == "extracted",
                Job.skill_extraction_status == "ANALYZED",
            ),
        )
        .outerjoin(Skill, Skill.id == JobSkill.skill_id)
        .where(
            Job.company_id == company_id, Job.status == "ACTIVE",
            JobSource.enabled.is_(True), JobSource.is_demo.is_(False),
        )
        .order_by(Job.id, JobSkill.skill_id)
    )
    grouped: dict[str, dict] = {}
    for row in db.execute(statement):
        (job_id, title, location, work_mode, experience_level, department, extraction_status,
         first_seen, skill_id, skill_name, category, required_level, importance, origin) = row
        job = grouped.setdefault(job_id, {
            "job_id": job_id, "title": title, "location": location, "work_arrangement": work_mode,
            "experience_level": experience_level, "department": department,
            "extraction_status": extraction_status, "first_seen": first_seen, "skills": {},
        })
        if not skill_id or not skill_name:
            continue
        key = normalize_skill(skill_name)
        candidate = {
            "skill": skill_name, "category": category or "Uncategorized",
            "requirement_level": required_level if required_level and required_level > 0 else None,
            "importance": _importance(importance), "origin": origin,
        }
        existing = job["skills"].get(key)
        rank = (origin == "manual", candidate["requirement_level"] is not None,
                candidate["importance"] == "REQUIRED", candidate["requirement_level"] or 0)
        if existing is None or rank > existing["_rank"]:
            candidate["_rank"] = rank
            job["skills"][key] = candidate

    role_title_aliases = _title_aliases(target_role)
    department_terms = tuple(_tokens(value) for value in _ROLE_DEPARTMENTS.get(target_role, ()))
    relevant: list[dict] = []
    for job in grouped.values():
        job_skills = job["skills"]
        overlap = len(set(job_skills) & template_skill_keys)
        title_match = any(_contains_phrase(job["title"], alias) for alias in role_title_aliases)
        department_match = any(_contains_phrase(job["department"], phrase) for phrase in department_terms)
        overlap_needed = max(2, math.ceil(len(template_skill_keys) * 0.30))
        department_skill_match = department_match and overlap >= overlap_needed
        if not title_match and not department_skill_match:
            continue

        matched: list[dict] = []
        missing: list[dict] = []
        not_assessed: list[dict] = []
        for key, requirement in sorted(job_skills.items(), key=lambda pair: pair[1]["skill"].casefold()):
            payload = _skill_payload(
                requirement["skill"], requirement["category"], assessments.get(key),
                requirement_level=requirement["requirement_level"], importance=requirement["importance"],
            )
            bucket = payload.pop("_group")
            {"matched_skills": matched, "missing_skills": missing,
             "not_assessed_skills": not_assessed}[bucket].append(payload)
        requirement_count = len(job_skills)
        assessed_count = len(matched) + len(missing)
        coverage = round(100 * assessed_count / requirement_count, 1) if requirement_count else 0.0
        sufficient = (
            job["extraction_status"] == "ANALYZED"
            and requirement_count >= _MIN_RANK_REQUIREMENTS
            and coverage >= _MIN_RANK_ASSESSMENT_COVERAGE
        )
        basis = "TITLE" if title_match else "DEPARTMENT_AND_SKILLS"
        if title_match:
            reason = f"The job title contains the exact {target_role} role phrase (or its spacing variant)."
            if department_skill_match:
                reason += f" Its department and {overlap} target-role template skills also align."
        else:
            reason = f"The {job['department']} department aligns, and {overlap} of {len(template_skill_keys)} skills overlap the {target_role} role profile."
        if requirement_count == 0:
            reason += " No analyzed extracted skill requirements are available for a compatibility comparison."
        elif not sufficient:
            reason += " Listing or assessment coverage is limited, so this opportunity is ranked below data-sufficient matches."
        relevant.append({
            "job_id": job["job_id"], "title": job["title"], "location": job["location"],
            "work_arrangement": job["work_arrangement"],
            "experience_level": job["experience_level"] if job["experience_level"] not in ("", "Not specified") else None,
            "matched_skills": matched, "missing_skills": missing,
            "not_assessed_skills": not_assessed, "requirement_count": requirement_count,
            "assessed_count": assessed_count, "assessment_coverage_percent": coverage,
            "ranking_confidence": "SUFFICIENT" if sufficient else "LIMITED",
            "role_match_basis": basis, "match_explanation": reason,
            "experience_caveat": "Role alignment does not determine seniority or experience eligibility; review the employer's requirements.",
            "_present_rate": len(matched) / requirement_count if requirement_count else 0.0,
            "_first_seen": job["first_seen"],
        })

    if not relevant:
        return _empty("NO_RELEVANT_OPPORTUNITIES", target_role, page, page_size)

    # Aggregate each normalized skill once across the complete relevant job set.
    aggregates: dict[str, dict] = {}
    # Reconstruct from the already-classified per-job groups to keep aggregation aligned
    # with the exact candidate rating and deduplication used for each opportunity.
    for job in relevant:
        for group in ("matched_skills", "missing_skills", "not_assessed_skills"):
            for item in job[group]:
                key = normalize_skill(item["skill"])
                aggregate = aggregates.setdefault(key, {
                    "name": item["skill"], "category": item["category"],
                    "candidate_level": item["candidate_level"], "jobs_requesting": 0,
                    "required_jobs": 0, "preferred_jobs": 0, "importance_counts": defaultdict(int),
                })
                aggregate["jobs_requesting"] += 1
                aggregate["importance_counts"][item["importance"]] += 1
                if item["importance"] == "REQUIRED":
                    aggregate["required_jobs"] += 1
                elif item["importance"] == "PREFERRED":
                    aggregate["preferred_jobs"] += 1

    assessed_skill_count = sum(item["candidate_level"] is not None for item in aggregates.values())
    union_count = len(aggregates)
    role_importance = {key: value[0] for key, value in template_by_key.items()}
    aggregate_payloads: dict[str, dict] = {}
    for key, item in aggregates.items():
        importance = ("REQUIRED" if item["required_jobs"] else "PREFERRED" if item["preferred_jobs"] else "UNSPECIFIED")
        role_template_importance = role_importance.get(key)
        profile_note = (
            f"Requested by {item['jobs_requesting']} relevant job(s)."
            + (f" Marked required in {item['required_jobs']} listing(s)." if item["required_jobs"] else "")
            + (" Also appears in the target-role profile." if role_template_importance else "")
        )
        payload = _skill_payload(
            item["name"], item["category"], item["candidate_level"], importance=importance,
            jobs_requesting=item["jobs_requesting"], required_jobs=item["required_jobs"],
            preferred_jobs=item["preferred_jobs"], role_template_importance=role_template_importance,
        )
        payload.pop("_group", None)
        payload["explanation"] = profile_note
        aggregate_payloads[key] = payload

    matched_skills = sorted((item for item in aggregate_payloads.values() if item["candidate_level"] is not None and item["candidate_level"] > 0), key=lambda item: item["skill"].casefold())
    missing_skills = sorted((item for item in aggregate_payloads.values() if item["candidate_level"] == 0), key=lambda item: item["skill"].casefold())
    not_assessed_skills = sorted((item for item in aggregate_payloads.values() if item["candidate_level"] is None), key=lambda item: item["skill"].casefold())
    priority_sort = lambda item: (
        -item["jobs_requesting"], -item["required_jobs"],
        0 if item["role_template_importance"] == "REQUIRED" else
        1 if item["role_template_importance"] == "PREFERRED" else 2,
        item["skill"].casefold(),
    )
    priority_missing = sorted(missing_skills, key=priority_sort)
    priority_not_assessed = sorted(not_assessed_skills, key=priority_sort)

    relevant.sort(key=lambda item: (
        item["ranking_confidence"] != "SUFFICIENT", -item["_present_rate"],
        -item["assessment_coverage_percent"], -len(item["matched_skills"]),
        -(item["_first_seen"].timestamp() if item["_first_seen"] else 0), item["job_id"],
    ))
    limited = sum(job["ranking_confidence"] == "LIMITED" for job in relevant)
    total = len(relevant)
    start = (page - 1) * page_size
    page_jobs = relevant[start:start + page_size]
    for job in page_jobs:
        job.pop("_present_rate", None)
        job.pop("_first_seen", None)
    return {
        "status": "READY", "target_role": target_role, "relevant_opportunities": total,
        "matched_skills": matched_skills, "missing_skills": missing_skills,
        "not_assessed_skills": not_assessed_skills, "skill_count": union_count,
        "assessed_skill_count": assessed_skill_count,
        "assessment_coverage_percent": round(100 * assessed_skill_count / union_count, 1) if union_count else 0.0,
        "limited_data_opportunities": limited, "opportunities": page_jobs, "total": total,
        "page": page, "page_size": page_size, "priority_missing_skills": priority_missing,
        "priority_not_assessed_skills": priority_not_assessed,
        "ranking_method": "Exact role-title phrase or department plus a threshold overlap with the existing role template. Ranked by sufficient data (at least 3 requirements and 50% assessment coverage), then assessed skill presence and coverage. Skill presence is not a proficiency guarantee, hiring probability, or employer ATS score.",
    }
