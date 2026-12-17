from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas import ORM


class CompanyOut(ORM):
    id: str
    slug: str
    name: str
    industry: str | None = None
    headquarters: str | None = None
    size: str | None = None
    description: str | None = None
    website_url: str | None = None
    careers_url: str | None = None
    logo_url: str | None = None
    active_jobs: int = 0
    followed: bool = False


class CompanyDirectoryPage(BaseModel):
    items: list[CompanyOut]
    total: int = Field(ge=0)
    page: int = Field(ge=1)
    page_size: Literal[12] = 12
    industries: list[str]
    locations: list[str]


class InsightGroup(BaseModel):
    name: str
    count: int


class InsightDistribution(BaseModel):
    items: list[InsightGroup]
    known: int
    total: int


class PostingActivity(BaseModel):
    date: str
    count: int


class CompanyIntelligence(BaseModel):
    company: CompanyOut
    open_positions: int
    recently_posted: int
    hiring_locations: int
    hiring_departments: int
    last_successful_sync: datetime | None
    job_sources: list[str] = Field(default_factory=list)
    departments: InsightDistribution
    locations: InsightDistribution
    work_arrangements: InsightDistribution
    employment_types: InsightDistribution
    posting_activity: list[PostingActivity]
    verified_posting_coverage: int


class SkillDemandItem(BaseModel):
    skill_id: str
    skill: str
    category: str
    jobs_requesting: int
    demand_percent: float


class SkillDemandPage(BaseModel):
    eligible_jobs: int
    analyzed_jobs: int
    insufficient_jobs: int
    awaiting_jobs: int
    failed_jobs: int
    extraction_coverage_percent: float
    unique_skills: int
    items: list[SkillDemandItem]
    total: int
    page: int
    page_size: int
    categories: list[str]
    departments: list[str]
    top_skills: list[SkillDemandItem]


class CompatibilitySkill(BaseModel):
    skill: str
    category: str
    candidate_level: int | None = None
    candidate_level_label: str
    requirement_level: int | None = None
    importance: Literal["REQUIRED", "PREFERRED", "UNSPECIFIED"]
    target_status: Literal["ON_TARGET", "BELOW_TARGET", "UNSPECIFIED", "NOT_ASSESSED", "MISSING"]
    jobs_requesting: int = 1
    required_jobs: int = 0
    preferred_jobs: int = 0
    role_template_importance: Literal["REQUIRED", "PREFERRED"] | None = None
    explanation: str


class CompatibilityOpportunity(BaseModel):
    job_id: str
    title: str
    location: str | None = None
    work_arrangement: str | None = None
    experience_level: str | None = None
    matched_skills: list[CompatibilitySkill]
    missing_skills: list[CompatibilitySkill]
    not_assessed_skills: list[CompatibilitySkill]
    requirement_count: int
    assessed_count: int
    assessment_coverage_percent: float
    ranking_confidence: Literal["SUFFICIENT", "LIMITED"]
    role_match_basis: Literal["TITLE", "DEPARTMENT_AND_SKILLS"]
    match_explanation: str
    experience_caveat: str


class CompanyCompatibility(BaseModel):
    status: Literal["READY", "NO_TARGET_ROLE", "UNSUPPORTED_ROLE", "NO_RELEVANT_OPPORTUNITIES"]
    target_role: str | None = None
    relevant_opportunities: int
    matched_skills: list[CompatibilitySkill]
    missing_skills: list[CompatibilitySkill]
    not_assessed_skills: list[CompatibilitySkill]
    skill_count: int
    assessed_skill_count: int
    assessment_coverage_percent: float
    limited_data_opportunities: int
    opportunities: list[CompatibilityOpportunity]
    total: int
    page: int
    page_size: int
    priority_missing_skills: list[CompatibilitySkill]
    priority_not_assessed_skills: list[CompatibilitySkill]
    ranking_method: str


class AdminCompaniesPage(BaseModel):
    items: list[CompanyOut]
    total: int = Field(ge=0)
    limit: Literal[10] = 10
    offset: int = Field(ge=0)


class CompanyIn(BaseModel):
    slug: str
    name: str
    industry: str | None = None
    headquarters: str | None = None
    size: str | None = None
    description: str | None = None
    website_url: str | None = None
    careers_url: str | None = None
    logo_url: str | None = None
