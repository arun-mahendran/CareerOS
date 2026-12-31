"""Job aggregation tests on an isolated SQLite database; never touch a deployed database.

Set LIVE_BOARD_TESTS=1 to also call the real public Greenhouse/Lever/Ashby endpoints.
"""
import os

os.environ["DATABASE_URL"] = "sqlite://"
os.environ["JWT_SECRET_KEY"] = "job-sync-tests-only-not-a-production-secret"

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, func, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.security import get_current_user
from app.models import Company, FollowedCompany, Job, JobSkill, JobSource, Notification, Skill, User
from app.routers.jobs import opportunities as opportunities_router, router as jobs_router
from app.routers.companies import router as companies_router
from app.services import job_providers, job_service, job_sources
from app.services.job_providers import NormalizedJob, ProviderError
from app.utils import utcnow

GH = {"jobs": [
    {"id": 101, "title": "Backend Engineer ", "absolute_url": "https://boards.greenhouse.io/acme/jobs/101",
     "location": {"name": "Remote - India"}, "departments": [{"name": "Engineering"}],
     "content": "&lt;p&gt;Build APIs&lt;/p&gt;", "first_published": "2026-10-01T10:00:00-04:00",
     "updated_at": "2026-10-02T10:00:00-04:00"},
    {"id": 102, "title": "Designer", "absolute_url": "https://boards.greenhouse.io/acme/jobs/102",
     "location": {"name": "Bengaluru"}, "content": ""},
    {"title": "missing id is skipped"},
]}
LEVER = [{"id": "abc", "text": "Data Analyst", "hostedUrl": "https://jobs.lever.co/acme/abc",
          "applyUrl": "https://jobs.lever.co/acme/abc/apply", "categories": {"commitment": "Full-time",
          "location": "Pune", "team": "Data"}, "workplaceType": "hybrid", "descriptionPlain": "Analyse",
          "createdAt": 1790000000000}]
ASHBY = {"jobs": [{"id": "z1", "title": "SRE", "jobUrl": "https://jobs.ashbyhq.com/acme/z1",
                   "applyUrl": "https://jobs.ashbyhq.com/acme/z1/application", "employmentType": "FullTime",
                   "workplaceType": "Remote", "location": "Remote", "isListed": True,
                   "shouldDisplayCompensationOnJobPostings": True,
                   "compensation": {"compensationTierSummary": "$100K – $120K"},
                   "publishedAt": "2026-10-03T00:00:00Z", "descriptionPlain": "Keep it up"},
                  {"id": "z2", "title": "Hidden", "jobUrl": "https://x", "isListed": False}]}


def nj(ext, title="Role", **kw):
    return NormalizedJob(external_id=ext, title=title, description=kw.pop("description", "d"), official_url=f"https://x/{ext}",
                         apply_url=f"https://x/{ext}/apply", **kw)


@pytest.fixture
def ctx():
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    names = ("users", "companies", "followed_companies", "job_sources", "jobs", "skills", "job_skills", "notifications",
             "saved_jobs", "activity_events")
    Base.metadata.create_all(engine, tables=[Base.metadata.tables[n] for n in names])  # test-only; real DBs use Alembic
    with Session(engine, expire_on_commit=False) as db:
        co = Company(slug="acme", name="Acme")
        db.add(co)
        db.flush()
        src = JobSource(key="greenhouse-global-acme", name="Acme · Greenhouse", kind="ATS", provider="greenhouse",
                        board_token="acme", company_id=co.id, enabled=True, status="UNVERIFIED")
        users = [User(email=f"u{i}@x.io", password_hash="x") for i in range(2)]
        db.add_all([src, *users])
        db.flush()
        db.add(FollowedCompany(user_id=users[0].id, company_id=co.id))
        db.commit()
        yield SimpleNamespace(db=db, engine=engine, src=src, co=co, users=users)
    engine.dispose()


def patch_fetch(monkeypatch, result):
    def fake(self, token, region="global", client=None):
        if isinstance(result, Exception):
            raise result
        return result() if callable(result) else result
    monkeypatch.setattr(job_providers.Greenhouse, "fetch", fake)


# ---- adapters
def test_greenhouse_parses_and_skips_invalid():
    jobs = job_providers.Greenhouse().parse(GH, "acme")
    assert [j.external_id for j in jobs] == ["101", "102"]
    j = jobs[0]
    assert j.title == "Backend Engineer" and j.description == "Build APIs" and j.department == "Engineering"
    assert j.work_mode == "Remote" and j.published_at is not None and j.apply_url.endswith("/101")
    assert j.published_at == datetime(2026, 10, 1, 14, 0, tzinfo=timezone.utc)
    assert jobs[1].work_mode is None and jobs[1].published_at is None  # nothing invented


def test_lever_and_ashby_parse():
    lv = job_providers.Lever().parse(LEVER, "acme")[0]
    assert (lv.employment_type, lv.work_mode, lv.department) == ("Full-time", "Hybrid", "Data")
    assert lv.apply_url.endswith("/apply")
    assert lv.published_at is None  # Lever createdAt is not a verified publication timestamp
    ab = job_providers.Ashby().parse(ASHBY, "acme")
    assert ab[0].published_at == datetime(2026, 10, 3, tzinfo=timezone.utc)
    assert len(ab) == 1 and ab[0].salary == "$100K – $120K" and ab[0].employment_type == "Full-time"


def test_bad_shape_rejected():
    with pytest.raises(ProviderError) as e:
        job_providers.Greenhouse().parse({"oops": 1}, "acme")
    assert e.value.kind == "INVALID_RESPONSE"
    with pytest.raises(ProviderError):
        job_providers.Lever().fetch("../etc")


# ---- sync pipeline
def count(db, model, *where):
    return db.scalar(select(func.count()).select_from(model).where(*where))


def test_repeat_sync_no_duplicates_and_new_only_once(ctx, monkeypatch):
    patch_fetch(monkeypatch, [nj("1"), nj("2"), nj("2")])
    r1 = job_sources.run_sync(ctx.db, ctx.src)
    assert r1.ok and (r1.new, r1.fetched) == (2, 3)
    first_seen = {j.external_id: j.first_seen_at for j in ctx.db.scalars(select(Job)).all()}
    r2 = job_sources.run_sync(ctx.db, ctx.src)
    assert (r2.new, r2.updated, r2.unchanged) == (0, 0, 2)
    assert count(ctx.db, Job) == 2
    assert {j.external_id: j.first_seen_at for j in ctx.db.scalars(select(Job)).all()} == first_seen
    assert ctx.src.status == "OK" and ctx.src.validated_at is not None


def test_unchanged_sync_reads_narrow_job_state_and_skips_skill_catalog(ctx):
    description = "description payload " * 700
    requirements = "requirements payload " * 250
    listings = [nj(f"bulk-{i}", f"Role {i}", description=description) for i in range(8)]
    jobs = []
    for listing in listings:
        job = Job(
            source_id=ctx.src.id, company_id=ctx.co.id, slug=f"bulk-{listing.external_id}",
            external_id=listing.external_id, title=listing.title, location="Remote", work_mode="Remote",
            level="Not specified", min_experience_years=0, description=description, requirements=requirements,
            official_url=listing.official_url, apply_url=listing.apply_url, posted_at=utcnow(),
            first_seen_at=utcnow(), content_hash=job_sources._hash(listing),
            skill_extraction_status="ANALYZED",
            skill_extraction_fingerprint=job_sources.extraction_fingerprint(description, requirements),
            skill_extraction_version=job_sources.EXTRACTION_VERSION,
        )
        jobs.append(job)
    ctx.db.add_all(jobs)
    ctx.db.commit()

    statements = []
    listener = lambda _conn, _cursor, statement, _params, _context, _many: statements.append(statement.lower())
    event.listen(ctx.engine, "before_cursor_execute", listener)
    try:
        legacy_rows = ctx.db.scalars(select(Job).where(Job.source_id == ctx.src.id)).all()
        ctx.db.scalars(select(Skill)).all()  # prior sync path loaded the catalog on every pass
        legacy_select_count = sum(sql.lstrip().startswith("select") for sql in statements)
        legacy_bytes = sum(
            len(str(value).encode("utf-8"))
            for job in legacy_rows
            for value in (job.description, job.requirements, job.title, job.location, job.official_url, job.apply_url)
            if value is not None
        )
        statements.clear()
        ctx.db.expunge_all()
        result = job_sources.apply_listings(ctx.db, ctx.src, listings)
        optimized_selects = [sql for sql in statements if sql.lstrip().startswith("select")]
    finally:
        event.remove(ctx.engine, "before_cursor_execute", listener)

    state_fields = (
        Job.id, Job.external_id, Job.content_hash, Job.status, Job.posted_at, Job.first_seen_at,
        Job.missing_since, Job.skill_extraction_status, Job.skill_extraction_fingerprint,
        Job.skill_extraction_version,
    )
    optimized_rows = ctx.db.execute(select(*state_fields).where(Job.source_id == ctx.src.id)).all()
    optimized_bytes = sum(
        len(str(value).encode("utf-8"))
        for row in optimized_rows for value in row if value is not None
    )

    assert result.unchanged == len(listings)
    assert legacy_select_count == 2 and len(optimized_selects) == 1
    assert all("jobs.description" not in sql and "jobs.requirements" not in sql for sql in optimized_selects)
    assert legacy_bytes > 100_000 and optimized_bytes < legacy_bytes // 10


def test_new_job_sync_does_not_refresh_large_inserted_job_rows(ctx):
    listing = nj("new-large", "Backend Engineer", description="large job body " * 900)
    statements = []
    listener = lambda _conn, _cursor, statement, _params, _context, _many: statements.append(statement.lower())
    event.listen(ctx.engine, "before_cursor_execute", listener)
    try:
        result = job_sources.apply_listings(ctx.db, ctx.src, [listing])
    finally:
        event.remove(ctx.engine, "before_cursor_execute", listener)
    job_selects = [sql for sql in statements if "from jobs" in sql]
    assert result.new == 1 and result.notifications == 1
    assert len(job_selects) == 1
    assert "jobs.description" not in job_selects[0]


def test_changed_job_counts_as_updated(ctx, monkeypatch):
    patch_fetch(monkeypatch, [nj("1")])
    job_sources.run_sync(ctx.db, ctx.src)
    patch_fetch(monkeypatch, [nj("1", title="Senior Role")])
    r = job_sources.run_sync(ctx.db, ctx.src)
    assert (r.new, r.updated) == (0, 1)
    assert ctx.db.scalar(select(Job.title)) == "Senior Role"


def test_sync_extracts_requirement_skills_idempotently_and_preserves_manual_mappings(ctx, monkeypatch):
    description = """Requirements:
- Strong experience with Python and SQL.
Preferred skills:
- AWS is nice to have.
Responsibilities:
- Build products and communicate with teams.
"""
    patch_fetch(monkeypatch, [nj("extract-1", "Engineer", description=description)])
    job_sources.run_sync(ctx.db, ctx.src)
    job = ctx.db.scalar(select(Job).where(Job.external_id == "extract-1"))
    assert job is not None and job.skill_extraction_status == "ANALYZED"
    extracted = {row.skill.name: row for row in job.skills}
    assert set(extracted) == {"Python", "SQL", "AWS"}
    assert extracted["Python"].importance == "REQUIRED" and extracted["Python"].required_level == 0
    assert extracted["AWS"].importance == "PREFERRED" and extracted["AWS"].required_level == 0
    manual = Skill(name="Manual-only", category="Core")
    ctx.db.add(manual)
    ctx.db.flush()
    job.skills.append(JobSkill(skill=manual, origin="manual", required_level=0, importance="UNSPECIFIED"))
    ctx.db.commit()
    job_sources.run_sync(ctx.db, ctx.src)
    assert len(job.skills) == 4
    patch_fetch(monkeypatch, [nj("extract-1", "Engineer", description="Requirements:\\n- Java experience required.")])
    job_sources.run_sync(ctx.db, ctx.src)
    assert {row.skill.name for row in job.skills if row.origin == "extracted"} == {"Java"}
    assert any(row.skill.name == "Manual-only" and row.origin == "manual" for row in job.skills)


def test_failure_keeps_existing_jobs(ctx, monkeypatch):
    patch_fetch(monkeypatch, [nj("1")])
    job_sources.run_sync(ctx.db, ctx.src)
    patch_fetch(monkeypatch, ProviderError("NETWORK", "down"))
    r = job_sources.run_sync(ctx.db, ctx.src)
    assert not r.ok and r.error_kind == "NETWORK"
    assert ctx.src.status == "ERROR" and "NETWORK" in ctx.src.last_error
    assert count(ctx.db, Job, Job.status == "ACTIVE") == 1


def test_missing_job_expires_only_after_grace(ctx, monkeypatch):
    patch_fetch(monkeypatch, [nj("1"), nj("2")])
    job_sources.run_sync(ctx.db, ctx.src)
    patch_fetch(monkeypatch, [nj("1")])
    job_sources.run_sync(ctx.db, ctx.src)
    j2 = ctx.db.scalar(select(Job).where(Job.external_id == "2"))
    assert j2.status == "ACTIVE" and j2.missing_since is not None
    j2.missing_since = utcnow() - timedelta(hours=7)
    ctx.db.commit()
    r = job_sources.run_sync(ctx.db, ctx.src)
    assert r.expired == 1 and j2.status == "EXPIRED"
    patch_fetch(monkeypatch, [nj("1"), nj("2")])  # reappears -> active again, not "new"
    r = job_sources.run_sync(ctx.db, ctx.src)
    assert r.new == 0 and j2.status == "ACTIVE"


def test_followers_notified_once(ctx, monkeypatch):
    patch_fetch(monkeypatch, [nj("1")])
    r = job_sources.run_sync(ctx.db, ctx.src)
    assert r.notifications == 1
    job_sources.run_sync(ctx.db, ctx.src)
    patch_fetch(monkeypatch, [nj("1", title="Changed")])
    job_sources.run_sync(ctx.db, ctx.src)
    assert count(ctx.db, Notification) == 1
    assert count(ctx.db, Notification, Notification.user_id == ctx.users[1].id) == 0


def test_overlapping_sync_is_skipped(ctx, monkeypatch):
    patch_fetch(monkeypatch, [nj("1")])
    assert job_sources.acquire_lock(ctx.db, ctx.src.id)
    r = job_sources.run_sync(ctx.db, ctx.src)
    assert r.skipped and count(ctx.db, Job) == 0


def test_disabled_source_not_synced(ctx, monkeypatch):
    patch_fetch(monkeypatch, [nj("1")])
    ctx.src.enabled = False
    r = job_sources.run_sync(ctx.db, ctx.src)
    assert not r.ok and r.error_kind == "DISABLED" and count(ctx.db, Job) == 0


# ---- opportunities API
def test_api_filters_sort_pagination_and_demo_hidden(ctx, monkeypatch):
    patch_fetch(monkeypatch, [nj("1", "Backend Engineer", work_mode="Remote", employment_type="Full-time",
                                 location="Pune", published_at=utcnow() - timedelta(days=1)),
                              nj("2", "Designer", work_mode="Hybrid", employment_type="Contract", location="Delhi",
                                 published_at=utcnow())])
    job_sources.run_sync(ctx.db, ctx.src)
    demo = JobSource(key="demo", name="demo", kind="DEMO", is_demo=True, status="OK")
    ctx.db.add(demo)
    ctx.db.flush()
    ctx.db.add(Job(slug="demo-1", company_id=ctx.co.id, source_id=demo.id, external_id="d1", title="Demo role",
                   location="X", work_mode="Remote", level="Junior", description="", official_url="https://d",
                   apply_url="https://d", posted_at=utcnow(), first_seen_at=utcnow()))
    ctx.db.commit()
    app = FastAPI()
    app.include_router(jobs_router)
    app.dependency_overrides[get_db] = lambda: ctx.db
    app.dependency_overrides[get_current_user] = lambda: ctx.users[0]
    c = TestClient(app)
    body = c.get("/jobs").json()
    assert body["page_size"] == 25
    assert [i["title"] for i in body["items"]] == ["Designer", "Backend Engineer"]  # newest first, no demo
    assert body["meta"]["configured_sources"] == 1 and body["meta"]["healthy_sources"] == 1
    assert body["meta"]["new_jobs"] == 2 and all(i["is_new"] for i in body["items"])
    assert [i["title"] for i in c.get("/jobs", params={"remote": True}).json()["items"]] == ["Backend Engineer"]
    assert c.get("/jobs", params={"employment_type": "contract"}).json()["total"] == 1
    assert c.get("/jobs", params={"location": "pune"}).json()["total"] == 1
    assert c.get("/jobs", params={"q": "design"}).json()["total"] == 1
    p2 = c.get("/jobs", params={"page": 2, "page_size": 1}).json()
    assert p2["total"] == 2 and [i["title"] for i in p2["items"]] == ["Backend Engineer"]
    assert c.get("/jobs", params={"include_demo": True}).json()["total"] == 2  # legacy demo rows can never be requested


def test_opportunities_uses_lightweight_summary_and_twenty_five_default(ctx, monkeypatch):
    patch_fetch(monkeypatch, [
        nj("summary-1", "Backend Engineer", description="large role description " * 200),
        nj("summary-2", "Data Engineer", description="large role description " * 200),
    ])
    job_sources.run_sync(ctx.db, ctx.src)
    app = FastAPI()
    app.include_router(jobs_router)
    app.include_router(opportunities_router)
    app.dependency_overrides[get_db] = lambda: ctx.db
    app.dependency_overrides[get_current_user] = lambda: ctx.users[0]
    client = TestClient(app)
    statements = []
    listener = lambda _conn, _cursor, statement, _params, _context, _many: statements.append(statement.lower())
    event.listen(ctx.engine, "before_cursor_execute", listener)
    try:
        full = client.get("/jobs")
        full_statements = statements[:]
        statements.clear()
        summary = client.get("/opportunities")
        summary_statements = statements[:]
    finally:
        event.remove(ctx.engine, "before_cursor_execute", listener)

    body = summary.json()
    assert body["page_size"] == 25 and len(body["items"]) == 2
    assert "description" not in body["items"][0] and "skills" not in body["items"][0]
    assert body["items"][0]["company_logo_url"] is None
    assert len(summary.content) < len(full.content)
    assert len(full.content) - len(summary.content) >= 8_000
    job_select = next(sql for sql in summary_statements if "jobs.apply_url" in sql)
    selected_columns = job_select.split(" from ", 1)[0]
    assert "jobs.description" not in selected_columns and "jobs.requirements" not in selected_columns
    assert len(full_statements) == 8
    assert len(summary_statements) == 5


def test_company_directory_and_intelligence_use_eligible_jobs(ctx):
    now = utcnow()
    ctx.co.industry = "Technology"
    ctx.co.headquarters = "Pune"
    for i in range(13):
        ctx.db.add(Company(slug=f"company-{i:02}", name=f"Company {i:02}"))
    lever = JobSource(key="lever-acme", name="Lever", kind="ATS", provider="lever",
                      company_id=ctx.co.id, enabled=True)
    disabled = JobSource(key="disabled-acme", name="Disabled", kind="ATS", provider="ashby",
                         company_id=ctx.co.id, enabled=False)
    ctx.db.add_all([lever, disabled])
    ctx.db.flush()
    for source, external_id, title, mode, employment in (
        (ctx.src, "gh", "Backend Engineer", "Remote", "Full-time"),
        (lever, "lever", "Designer", "Not specified", None),
        (disabled, "hidden", "Hidden job", "Hybrid", "Contract"),
    ):
        ctx.db.add(Job(slug=external_id, company_id=ctx.co.id, source_id=source.id,
                       external_id=external_id, title=title, location="Pune", work_mode=mode,
                       level="Not specified", department="Engineering", employment_type=employment,
                       description="", official_url="https://example.test/job", apply_url="https://example.test/apply",
                       posted_at=now, posted_at_known=True, first_seen_at=now))
    analyzed_job = ctx.db.scalar(select(Job).where(Job.external_id == "gh"))
    analyzed_job.skill_extraction_status = "ANALYZED"
    analyzed_job.skill_extraction_fingerprint = "a" * 64
    analyzed_job.skill_extraction_version = job_sources.EXTRACTION_VERSION
    python_skill = Skill(name="Python", category="Languages")
    ctx.db.add(python_skill)
    ctx.db.flush()
    analyzed_job.skills.append(JobSkill(skill=python_skill, origin="extracted", required_level=0, importance="REQUIRED"))
    ctx.db.scalar(select(Job).where(Job.external_id == "lever")).skill_extraction_status = "INSUFFICIENT"
    ctx.db.commit()
    app = FastAPI()
    app.include_router(companies_router)
    app.dependency_overrides[get_db] = lambda: ctx.db
    app.dependency_overrides[get_current_user] = lambda: ctx.users[0]
    client = TestClient(app)
    first = client.get("/companies/page").json()
    assert first["total"] == 14 and len(first["items"]) == 12
    assert len(client.get("/companies/page", params={"page": 2}).json()["items"]) == 2
    assert client.get("/companies/page", params={"q": "Backend"}).json()["total"] == 1
    assert client.get("/companies/page", params={"industry": "Technology", "location": "Pune"}).json()["total"] == 1
    assert client.get("/companies/page", params={"hiring_now": True}).json()["total"] == 1
    assert client.get("/companies/page", params={"following": True}).json()["total"] == 1
    assert client.get("/companies/page", params={"page": 3}).json()["items"] == []
    assert client.get("/companies/page", params={"page": 0}).status_code == 422
    demand = client.get(f"/companies/{ctx.co.id}/skill-demand").json()
    assert demand["eligible_jobs"] == 2 and demand["analyzed_jobs"] == 1
    assert demand["insufficient_jobs"] == 1 and demand["awaiting_jobs"] == 0
    assert demand["extraction_coverage_percent"] == 50.0
    assert demand["items"][0]["skill"] == "Python" and demand["items"][0]["demand_percent"] == 100.0
    assert client.get(f"/companies/{ctx.co.id}/skill-demand", params={"department": "Engineering"}).json()["analyzed_jobs"] == 1
    insight = client.get(f"/companies/{ctx.co.id}/intelligence").json()
    assert insight["open_positions"] == 2 and insight["recently_posted"] == 1
    assert insight["verified_posting_coverage"] == 1
    assert insight["job_sources"] == ["Greenhouse", "Lever"]
    assert insight["departments"]["total"] == 2
    assert insight["work_arrangements"]["known"] == 1
    assert {row["name"] for row in insight["work_arrangements"]["items"]} == {"Remote", "Unknown"}
    assert insight["employment_types"]["known"] == 1
    jobs = client.get(f"/companies/{ctx.co.id}/jobs", params={"page_size": 1, "page": 2}).json()
    assert jobs["total"] == 2 and len(jobs["items"]) == 1
    assert client.get(f"/companies/{ctx.co.id}/jobs", params={"skill": "Python"}).json()["total"] == 1
    assert client.get(f"/companies/{ctx.co.id}/jobs", params={"q": "Backend"}).json()["total"] == 1
    assert client.get(f"/companies/{ctx.co.id}/jobs", params={"q": "no matching role"}).json()["total"] == 0
    assert client.get("/companies/does-not-exist/intelligence").status_code == 404
    unauthenticated = FastAPI()
    unauthenticated.include_router(companies_router)
    unauthenticated.dependency_overrides[get_db] = lambda: ctx.db
    assert TestClient(unauthenticated).get("/companies/page").status_code == 401


def test_date_posted_ranges_require_verified_dates_and_filter_before_pagination(ctx, monkeypatch):
    now = datetime(2026, 12, 17, 12, 0, tzinfo=timezone.utc)
    monkeypatch.setattr(job_service, "utcnow", lambda: now)
    ashby = JobSource(key="ashby-acme", name="Acme Ashby", kind="ATS", provider="ashby",
                      company_id=ctx.co.id, enabled=True, status="OK")
    lever = JobSource(key="lever-acme", name="Acme Lever", kind="ATS", provider="lever",
                      company_id=ctx.co.id, enabled=True, status="OK")
    ctx.db.add_all([ashby, lever])
    ctx.db.flush()
    entries = [
        ("h23", "Verified 23 hours", ctx.src, now - timedelta(hours=23, minutes=59), True, "Pune", "Full-time"),
        ("h24", "Verified 24 hours", ashby, now - timedelta(hours=24), True, "Pune", "Full-time"),
        ("h24plus", "Verified 24 hours plus", ctx.src, now - timedelta(hours=24, seconds=1), True, "Pune", "Full-time"),
        ("d3", "Verified 3 days", ctx.src, now - timedelta(days=3), True, "Pune", "Full-time"),
        ("d7", "Verified 7 days", ashby, now - timedelta(days=7), True, "Pune", "Full-time"),
        ("d30", "Verified 30 days", ctx.src, now - timedelta(days=30), True, "Pune", "Full-time"),
        ("d30plus", "Verified 30 days plus", ctx.src, now - timedelta(days=30, seconds=1), True, "Pune", "Full-time"),
        ("missing", "Missing publication date", ctx.src, now - timedelta(hours=1), False, "Pune", "Full-time"),
        # Simulates a historical Lever row previously marked known from createdAt.
        ("lever", "Lever createdAt only", lever, now - timedelta(hours=1), True, "Pune", "Full-time"),
        ("future", "Future timestamp", ctx.src, now + timedelta(seconds=1), True, "Pune", "Full-time"),
        ("other", "Other location", ctx.src, now - timedelta(days=40), True, "Delhi", "Contract"),
    ]
    for external_id, title, source, posted_at, known, location, employment_type in entries:
        ctx.db.add(Job(
            slug=f"date-{external_id}", company_id=ctx.co.id, source_id=source.id,
            external_id=external_id, title=title, location=location, work_mode="Remote",
            level="Not specified", min_experience_years=0, description="Role",
            official_url=f"https://example.test/{external_id}", apply_url=f"https://example.test/{external_id}/apply",
            status="ACTIVE", posted_at=posted_at, posted_at_known=known,
            employment_type=employment_type, first_seen_at=now - timedelta(days=40),
        ))
    ctx.db.commit()

    app = FastAPI()
    app.include_router(jobs_router)
    app.dependency_overrides[get_db] = lambda: ctx.db
    app.dependency_overrides[get_current_user] = lambda: ctx.users[0]
    c = TestClient(app)

    def titles(range_value):
        return [item["title"] for item in c.get("/jobs", params={"posted_within": range_value}).json()["items"]]

    assert titles("24h") == ["Verified 23 hours", "Verified 24 hours"]
    assert titles("3d") == ["Verified 23 hours", "Verified 24 hours", "Verified 24 hours plus", "Verified 3 days"]
    assert titles("7d") == ["Verified 23 hours", "Verified 24 hours", "Verified 24 hours plus", "Verified 3 days", "Verified 7 days"]
    assert titles("30d") == ["Verified 23 hours", "Verified 24 hours", "Verified 24 hours plus", "Verified 3 days", "Verified 7 days", "Verified 30 days"]
    assert c.get("/jobs").json()["total"] == len(entries)  # Any time retains Lever and undated listings.

    combined = c.get("/jobs", params={"posted_within": "7d", "location": "pune", "mode": "Remote",
                                      "employment_type": "full-time",
                                      "q": "verified", "page": 2, "page_size": 2}).json()
    assert combined["total"] == 5
    assert combined["page"] == 2 and [item["title"] for item in combined["items"]] == ["Verified 24 hours plus", "Verified 3 days"]

    lever_output = next(item for item in c.get("/jobs", params={"q": "Lever createdAt"}).json()["items"])
    assert lever_output["posted_at_known"] is False
    assert c.get("/jobs", params={"posted_within": "90d"}).status_code == 422


def test_sync_marks_lever_publication_date_unknown(ctx):
    ctx.src.provider = "lever"
    timestamp = utcnow()
    result = job_sources.apply_listings(ctx.db, ctx.src, [nj("lever-created", published_at=timestamp)])
    job = ctx.db.scalar(select(Job).where(Job.external_id == "lever-created"))
    assert result.new == 1
    assert job is not None and job.posted_at_known is False
    assert job.posted_at != timestamp  # Unverified provider timestamps are not stored as publication dates.


@pytest.mark.skipif(os.environ.get("LIVE_BOARD_TESTS") != "1", reason="set LIVE_BOARD_TESTS=1 for real API calls")
@pytest.mark.parametrize("provider,token", [("greenhouse", "airbnb"), ("lever", "palantir"), ("ashby", "ramp")])
def test_live_public_boards(provider, token):
    jobs = job_providers.PROVIDERS[provider].fetch(token)
    assert jobs and all(j.external_id and j.title and j.apply_url.startswith("https://") for j in jobs)
    with pytest.raises(ProviderError) as e:
        job_providers.PROVIDERS[provider].fetch("careeros-no-such-board-xyz")
    assert e.value.kind in ("NOT_FOUND", "HTTP")
