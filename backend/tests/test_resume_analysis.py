from types import SimpleNamespace
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.routers import ai
from app.services import ai_service
from app.services.ai_service import resume_structure_checks


def test_ai_client_uses_the_requested_provider_timeout(monkeypatch):
    from google import genai

    client_options = {}
    monkeypatch.setattr(
        ai_service,
        "get_settings",
        lambda: SimpleNamespace(GEMINI_API_KEY="test-key", AI_TIMEOUT_SECONDS=30),
    )
    monkeypatch.setattr(
        genai,
        "Client",
        lambda **kwargs: client_options.update(kwargs) or object(),
    )

    ai_service._client(timeout_seconds=90)

    assert client_options["http_options"] == {"timeout": 90_000}


def test_resume_analysis_endpoint_returns_grounded_suggestions_and_keyword_coverage(monkeypatch):
    timeout_values = []
    monkeypatch.setattr(
        ai_service,
        "extract_skills",
        lambda _: pytest.fail("analysis should use one combined AI request"),
    )

    def resume_intelligence(*_, timeout_seconds):
        timeout_values.append(timeout_seconds)
        return {
            "job_keywords": ["Python", "Kubernetes"],
            "suggestions": [{
                "section": "Professional summary",
                "original": "Experienced Python developer",
                "suggested": "Python developer with hands-on experience",
                "reason": "Makes the existing skill easier to scan.",
            }],
            "readability_feedback": ["Consider a more specific opening sentence."],
        }

    monkeypatch.setattr(ai, "get_settings", lambda: SimpleNamespace(RESUME_ANALYSIS_TIMEOUT_SECONDS=90))
    monkeypatch.setattr(
        ai_service,
        "resume_intelligence",
        resume_intelligence,
    )
    body = ai.ResumeAnalysisIn(
        resume_id=uuid4(),
        request_id=uuid4(),
        resume={
            "personal": {"name": "Ari", "email": "ari@example.com"},
            "summary": "Experienced Python developer",
            "experience": [],
            "projects": [],
            "education": [],
            "certifications": [],
            "skills": [{"category": "Languages", "skills": ["Python"]}],
        },
        job_description="Python and Kubernetes experience preferred.",
    )

    report = ai._build_resume_report(body)

    assert report["ok"] is True
    assert report["score"] == 40
    assert report["covered_keywords"] == ["Python"]
    assert report["missing_keywords"] == ["Kubernetes"]
    assert report["suggestions"][0]["suggested"] == "Python developer with hands-on experience"
    assert report["readability_feedback"] == ["Consider a more specific opening sentence."]
    assert timeout_values == [90]


def test_resume_analysis_rejects_oversized_resume_payload():
    with pytest.raises(ValidationError):
        ai.ResumeAnalysisIn(resume_id=uuid4(), request_id=uuid4(), resume={"summary": "x" * 30001})


def test_resume_analysis_rejects_job_fields_over_their_limits():
    with pytest.raises(ValidationError):
        ai.ResumeAnalysisIn(resume_id=uuid4(), request_id=uuid4(), resume={}, job_description="x" * 8001)
    with pytest.raises(ValidationError):
        ai.ResumeAnalysisIn(resume_id=uuid4(), request_id=uuid4(), resume={}, role="x" * 161)


def test_resume_structure_checks_report_missing_sections_without_claiming_ats_score():
    report = resume_structure_checks({})

    assert report["score"] == 0
    assert len(report["checks"]) == 5
    assert all(not check["passed"] for check in report["checks"])


def test_resume_structure_checks_score_only_present_resume_content():
    report = resume_structure_checks({
        "personal": {"name": "Ari", "email": "ari@example.com"},
        "summary": "A " + "professional developer " * 5,
        "projects": [{"name": "Portfolio", "description": "Built a portfolio site"}],
        "education": [{"degree": "BSc"}],
        "skills": [{"category": "Tools", "skills": ["Python"]}],
    })

    assert report["score"] == 100
    assert all(check["passed"] for check in report["checks"])


def test_resume_structure_checks_accept_certifications_as_education_evidence():
    report = resume_structure_checks({
        "personal": {"name": "Ari", "email": "ari@example.com"},
        "summary": "A " + "professional developer " * 5,
        "experience": [{"title": "Developer"}],
        "certifications": [{"name": "Cloud Practitioner"}],
        "skills": [{"category": "Tools", "skills": ["Python"]}],
    })

    assert report["score"] == 100
