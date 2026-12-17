from fastapi import HTTPException, status

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Job, Skill, SkillGap, SkillGapItem, UserSkill
from app.models.workspace import SkillRating
from app.services.job_skill_extraction import (
    JobRequirement,
    canonical_skill_category,
    category_for_skill,
    extract_job_requirements,
)

# Role templates used for ROLE-based analysis: skill -> (required level, importance, category)
ROLE_TEMPLATES: dict[str, dict[str, tuple[int, str, str]]] = {
    "Frontend Engineer": {
        "React": (80, "REQUIRED", "Core"), "TypeScript": (80, "REQUIRED", "Core"),
        "CSS & Layout": (70, "REQUIRED", "Core"), "Testing": (70, "REQUIRED", "Quality"),
        "Accessibility": (65, "REQUIRED", "Quality"), "System Design": (60, "PREFERRED", "Advanced"),
        "SQL": (55, "PREFERRED", "Advanced"),
    },
    "Backend Engineer": {
        "Python": (80, "REQUIRED", "Core"), "SQL": (75, "REQUIRED", "Core"),
        "REST APIs": (75, "REQUIRED", "Core"), "System Design": (65, "REQUIRED", "Advanced"),
        "Testing": (65, "REQUIRED", "Quality"), "Docker": (55, "PREFERRED", "Advanced"),
    },
    "Data Analyst": {
        "SQL": (80, "REQUIRED", "Core"), "Python": (65, "REQUIRED", "Core"),
        "Statistics": (65, "REQUIRED", "Core"), "Data Visualization": (70, "REQUIRED", "Core"),
        "Communication": (60, "PREFERRED", "Soft"),
    },
    "Java Full Stack Developer": {
        "Java": (75, "REQUIRED", "Core"), "Spring Boot": (75, "REQUIRED", "Frameworks"),
        "SQL": (75, "REQUIRED", "Core"), "REST APIs": (75, "REQUIRED", "Core"),
        "Data Structures": (50, "REQUIRED", "Core"), "React": (50, "REQUIRED", "Core"),
        "Git": (50, "REQUIRED", "Developer Tools"), "Docker": (50, "REQUIRED", "Cloud and DevOps"),
        "CI/CD": (25, "PREFERRED", "Cloud and DevOps"), "AWS": (25, "PREFERRED", "Cloud and DevOps"),
    },
    "Backend Developer": {
        "Node.js": (75, "REQUIRED", "Core"), "REST APIs": (75, "REQUIRED", "Core"),
        "SQL": (75, "REQUIRED", "Core"), "System Design": (65, "REQUIRED", "Advanced"),
        "Testing": (65, "REQUIRED", "Quality"), "Data Structures": (50, "REQUIRED", "Core"),
        "Git": (50, "REQUIRED", "Developer Tools"), "Docker": (50, "REQUIRED", "Cloud and DevOps"),
        "Microservices": (50, "PREFERRED", "APIs and Architecture"),
        "CI/CD": (25, "PREFERRED", "Cloud and DevOps"), "AWS": (25, "PREFERRED", "Cloud and DevOps"),
    },
    "Python Developer": {
        "Python": (75, "REQUIRED", "Core"), "REST APIs": (75, "REQUIRED", "Core"),
        "SQL": (50, "REQUIRED", "Core"), "Data Structures": (50, "REQUIRED", "Core"),
        "Testing": (50, "REQUIRED", "Quality"), "Git": (50, "REQUIRED", "Developer Tools"),
        "Docker": (50, "REQUIRED", "Cloud and DevOps"),
        "CI/CD": (25, "PREFERRED", "Cloud and DevOps"), "AWS": (25, "PREFERRED", "Cloud and DevOps"),
    },
    "Data Engineer": {
        "Python": (75, "REQUIRED", "Core"), "SQL": (75, "REQUIRED", "Core"),
        "Apache Spark": (50, "REQUIRED", "Data and Messaging"),
        "Apache Kafka": (50, "REQUIRED", "Data and Messaging"),
        "Distributed Systems": (50, "REQUIRED", "APIs and Architecture"),
        "Git": (50, "REQUIRED", "Developer Tools"), "Docker": (50, "REQUIRED", "Cloud and DevOps"),
        "AWS": (50, "PREFERRED", "Cloud and DevOps"),
        "Google Cloud": (50, "PREFERRED", "Cloud and DevOps"),
        "CI/CD": (25, "PREFERRED", "Cloud and DevOps"),
    },
}

ACTIONS = {
    "MISSING": "Start with a fundamentals course, then build one small project using {s}.",
    "PARTIAL": "Practice {s} on a real project and close the remaining gap with targeted exercises.",
    "STRONG": "Keep {s} sharp — reference it with concrete evidence on your resume.",
}

SKILL_ALIASES = {
    "js": "javascript", "javascript es6": "javascript", "ts": "typescript",
    "reactjs": "react", "node": "node.js", "nodejs": "node.js",
    "restful apis": "rest apis",
    "api development": "rest apis", "amazon web services": "aws", "amazon aws": "aws",
    "continuous integration/continuous delivery": "ci/cd",
}


def normalize_skill(name: str) -> str:
    key = " ".join(name.strip().lower().replace(".", "").split())
    return SKILL_ALIASES.get(key, key)


def get_or_create_skill(db: Session, name: str, category: str = "Core") -> Skill:
    s = db.scalar(select(Skill).where(Skill.name.ilike(name.strip())))
    if not s:
        s = Skill(name=name.strip(), category=category)
        db.add(s)
        db.flush()
    return s


def user_levels(db: Session, user_id: str) -> dict[str, int]:
    rows = db.scalars(select(UserSkill).where(UserSkill.user_id == user_id)).all()
    return {r.skill_id: r.level for r in rows}


def classify(current: int, required: int) -> str:
    if required <= 0:
        return "STRONG" if current > 0 else "MISSING"
    if current >= required:
        return "STRONG"
    if current >= max(1, required // 2):
        return "PARTIAL"
    return "MISSING"


def analyze(db: Session, user_id: str, target_type: str, target_role: str | None, job_id: str | None,
            ai_actions: dict[str, str] | None = None) -> SkillGap:
    levels = user_levels(db, user_id) if target_type != "JOB" else {}
    job_levels: dict[str, int] = {}
    reqs: list[tuple[Skill, int, str]] = []
    if target_type == "JOB":
        from app.services.job_service import get_job

        job = get_job(db, job_id or "")
        job_id = job.id
        structured: list[JobRequirement] = []
        for job_skill in job.skills:
            name = (job_skill.skill.name or "").strip()
            if not name:
                continue
            raw_level = job_skill.required_level
            level = raw_level if isinstance(raw_level, int) and 1 <= raw_level <= 100 else None
            importance = job_skill.importance if job_skill.importance in {"REQUIRED", "PREFERRED"} else "UNSPECIFIED"
            structured.append(JobRequirement(name, level, importance))

        catalog_names = db.scalars(select(Skill.name)).all()
        description = (job.description or "")[:8000]
        description_requirements = extract_job_requirements(description, catalog_names)
        by_name: dict[str, JobRequirement] = {normalize_skill(item.skill): item for item in structured}
        for item in description_requirements:
            by_name.setdefault(normalize_skill(item.skill), item)

        reqs = [
            (get_or_create_skill(db, item.skill, category_for_skill(item.skill)), item.level or 0, item.importance)
            for item in by_name.values()
        ]
        # The Skills page stores 0–4 ratings in skill_ratings. Use those live
        # assessments for JOB comparisons rather than the separate resume
        # profile table (whose levels use a 0–100 scale).
        job_levels = {
            normalize_skill(rating.skill): rating.level * 25
            for rating in db.scalars(select(SkillRating).where(SkillRating.user_id == user_id)).all()
        }
    else:
        tpl = ROLE_TEMPLATES.get(target_role or "", ROLE_TEMPLATES["Frontend Engineer"])
        reqs = [
            (get_or_create_skill(db, n, canonical_skill_category(n) or c), lvl, imp)
            for n, (lvl, imp, c) in tpl.items()
        ]

    if target_type == "JOB" and not reqs:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY,
                            "This job does not include enough skill requirements for analysis.")

    gap = SkillGap(user_id=user_id, target_type=target_type, target_role=target_role, job_id=job_id)
    for i, (skill, req, imp) in enumerate(reqs):
        cur = job_levels.get(normalize_skill(skill.name), 0) if target_type == "JOB" else levels.get(skill.id, 0)
        state = classify(cur, req)
        action = (ai_actions or {}).get(skill.name) or ACTIONS[state].format(s=skill.name)
        gap.items.append(SkillGapItem(skill_id=skill.id, current_level=cur, required_level=req,
                                      importance=imp, state=state, recommended_action=action, position=i))
    db.add(gap)
    db.commit()
    db.refresh(gap)
    return gap


def gap_out(gap: SkillGap) -> dict:
    groups: dict[str, list] = {"STRONG": [], "PARTIAL": [], "MISSING": []}
    hours = 0
    for it in gap.items:
        groups[it.state].append({
            "skill": it.skill.name, "category": it.skill.category, "current_level": it.current_level,
            "required_level": it.required_level or None,
            "level_basis": "UNSPECIFIED" if it.required_level <= 0 else "LISTING",
            "importance": it.importance, "state": it.state,
            "recommended_action": it.recommended_action,
        })
        hours += max(0, it.required_level - it.current_level) // 5
    return {"id": gap.id, "target_type": gap.target_type, "target_role": gap.target_role, "job_id": gap.job_id,
            "created_at": gap.created_at, "strong": groups["STRONG"], "partial": groups["PARTIAL"],
            "missing": groups["MISSING"], "estimated_hours": hours}
