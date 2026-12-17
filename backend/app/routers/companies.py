from fastapi import APIRouter, HTTPException, Query, Response, status
from sqlalchemy import select

from app.models import Subscription
from app.routers import DB, CurrentUser
from app.schemas.company import CompanyCompatibility, CompanyDirectoryPage, CompanyIntelligence, CompanyOut, SkillDemandPage
from app.schemas.job import JobPage
from app.services import company_compatibility_service, company_intelligence_service, company_service, job_service
from app.services.subscription_service import is_premium_active

router = APIRouter(prefix="/companies", tags=["Companies"])


@router.get("", response_model=list[CompanyOut])
def list_companies(user: CurrentUser, db: DB, q: str | None = None):
    return company_service.list_companies(db, user.id, q)


@router.get("/page", response_model=CompanyDirectoryPage)
def directory_page(user: CurrentUser, db: DB, q: str | None = Query(None, max_length=120),
                   industry: str | None = Query(None, max_length=120),
                   location: str | None = Query(None, max_length=160),
                   hiring_now: bool = False, following: bool = False, page: int = Query(1, ge=1)):
    return company_service.directory_page(db, user.id, q=q, industry=industry, location=location,
                                          hiring_now=hiring_now, following=following, page=page)


@router.get("/followed", response_model=list[CompanyOut])
def followed(user: CurrentUser, db: DB):
    return company_service.followed(db, user.id)


@router.get("/{company_id}", response_model=CompanyOut)
def get_company(company_id: str, user: CurrentUser, db: DB):
    return company_service.get(db, user.id, company_id)


@router.get("/{company_id}/intelligence", response_model=CompanyIntelligence)
def intelligence(company_id: str, user: CurrentUser, db: DB):
    return company_intelligence_service.get(db, user.id, company_id)


@router.get("/{company_id}/skill-demand", response_model=SkillDemandPage)
def skill_demand(company_id: str, user: CurrentUser, db: DB,
                 q: str | None = Query(None, max_length=120),
                 category: str | None = Query(None, max_length=60),
                 department: str | None = Query(None, max_length=160),
                 page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100)):
    company_service.get(db, user.id, company_id)
    return company_intelligence_service.skill_demand(db, company_id, query=q, category=category,
                                                       department=department, page=page, page_size=page_size)


@router.get("/{company_id}/compatibility", response_model=CompanyCompatibility)
def compatibility(company_id: str, user: CurrentUser, db: DB, response: Response,
                  page: int = Query(1, ge=1, le=10000), page_size: int = Query(5, ge=1, le=20)):
    # Read the existing entitlement without creating a default subscription row from a GET.
    subscription = db.scalar(select(Subscription).where(Subscription.user_id == user.id))
    if not subscription or not is_premium_active(subscription):
        raise HTTPException(status.HTTP_402_PAYMENT_REQUIRED,
                            "My Compatibility requires an active CareerOS Premium plan.")
    response.headers["Cache-Control"] = "private, no-store"
    return company_compatibility_service.get_compatibility(db, user.id, company_id, page=page, page_size=page_size)


@router.get("/{company_id}/jobs", response_model=JobPage)
def company_jobs(company_id: str, user: CurrentUser, db: DB, page: int = Query(1, ge=1),
                 page_size: int = Query(20, ge=1, le=100),
                 q: str | None = Query(None, max_length=120),
                 skill: str | None = Query(None, min_length=1, max_length=120),
                 department: str | None = Query(None, min_length=1, max_length=160)):
    c = company_service.get(db, user.id, company_id)
    return job_service.list_jobs(db, user.id, q, None, None, None, c["id"], "newest", page, page_size,
                                 skill=skill, department=department)


@router.post("/{company_id}/follow", status_code=status.HTTP_204_NO_CONTENT)
def follow(company_id: str, user: CurrentUser, db: DB):
    company_service.follow(db, user.id, company_id, True)


@router.delete("/{company_id}/follow", status_code=status.HTTP_204_NO_CONTENT)
def unfollow(company_id: str, user: CurrentUser, db: DB):
    company_service.follow(db, user.id, company_id, False)
