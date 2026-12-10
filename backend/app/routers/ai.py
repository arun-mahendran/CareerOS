"""AI helpers used by the Interview Prep and Resume Builder screens. Gemini is called only from the server.

Responses are {"ok": true, ...} on success or {"ok": false, "error": "..."} when the AI could not respond.
A failure is never replaced by made-up feedback.
"""

import json
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutureTimeout
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import select

from app.core.config import get_settings
from app.models import ResumeAnalysisUsage, ResumeDocument
from app.routers import CurrentUser, DB
from app.services import analysis_usage_service
from app.services import ai_service

router = APIRouter(prefix="/ai", tags=["AI"])
_pool = ThreadPoolExecutor(max_workers=4)

COACH = (
    "You are an interview practice coach. This is practice feedback, not an employer assessment. "
    "Judge only what the candidate wrote. Never invent experience, projects, employers, metrics or achievements. "
    "Do not predict whether they would pass. Do not give numeric scores. Be concise, specific and kind."
)
WORDING = (
    "Rewrite resume text for clarity and professional tone. Use ONLY facts present in the input. Never add skills, "
    "tools, employers, dates, certifications, achievements, metrics or results. Keep roughly the same length. Plain text."
)


class InterviewIn(BaseModel):
    question: str = Field(min_length=5, max_length=500)
    kind: Literal["technical", "behavioral", "project", "hr"]
    topic: str = Field(max_length=80)
    role: str | None = Field(default=None, max_length=120)
    answer: str | None = Field(default=None, max_length=6000)


class WordingIn(BaseModel):
    kind: Literal["summary", "bullet", "project"]
    text: str = Field(min_length=10, max_length=2000)
    role: str | None = Field(default=None, max_length=120)


class ResumeAnalysisIn(BaseModel):
    resume_id: UUID
    request_id: UUID
    resume: dict[str, Any]
    role: str | None = Field(default=None, max_length=160)
    job_description: str | None = Field(default=None, max_length=8000)

    @field_validator("resume")
    @classmethod
    def limit_resume_payload(cls, value: dict[str, Any]) -> dict[str, Any]:
        if len(json.dumps(value, ensure_ascii=True, separators=(",", ":"), default=str)) > 30000:
            raise ValueError("Resume content must be 30,000 characters or fewer.")
        return value


class AssistantMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)

    @field_validator("content")
    @classmethod
    def validate_content(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Message content cannot be blank.")
        return value.strip()


class AssistantChatIn(BaseModel):
    messages: list[AssistantMessage] = Field(min_length=1, max_length=12)

    @model_validator(mode="after")
    def validate_turns(self):
        if self.messages[0].role != "user" or self.messages[-1].role != "user":
            raise ValueError("Conversation must start and end with a user message.")
        return self


def _run(prompt: str) -> dict:
    fut = _pool.submit(ai_service._json, prompt)  # grounding rules are prepended inside ai_service
    try:
        data = fut.result(timeout=get_settings().AI_TIMEOUT_SECONDS)
    except FutureTimeout:
        raise HTTPException(504, "The AI took too long to respond. Please try again.")
    if not isinstance(data, dict):
        raise HTTPException(502, "The AI returned an unreadable response. Try again.")
    return data


def _run_ai(fn, *args, timeout_seconds: int):
    fut = _pool.submit(fn, *args, timeout_seconds=timeout_seconds)
    try:
        return fut.result(timeout=timeout_seconds + 5)
    except FutureTimeout:
        raise HTTPException(504, ai_service.ASSISTANT_TIMEOUT_MESSAGE)


def _safe(fn):
    try:
        return fn()
    except HTTPException as e:
        return {"ok": False, "error": str(e.detail)}


def _ctx(d: InterviewIn) -> str:
    return f"Question type: {d.kind}\nTopic: {d.topic}\n" + (f"Target role: {d.role}\n" if d.role else "") + f"Question: {d.question}\n"


@router.get("/assistant/status")
def assistant_status(_: CurrentUser):
    configured = bool(get_settings().GEMINI_API_KEY.strip())
    return {
        "configured": configured,
        "missing_env": None if configured else "GEMINI_API_KEY",
    }


@router.post("/assistant")
def career_assistant(body: AssistantChatIn, _: CurrentUser):
    settings = get_settings()
    if not settings.GEMINI_API_KEY.strip():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "CareerOS AI is not configured. Set GEMINI_API_KEY on the API server.",
        )
    messages = [message.model_dump() for message in body.messages]
    answer = _run_ai(
        ai_service.career_assist,
        messages,
        timeout_seconds=settings.ASSISTANT_TIMEOUT_SECONDS,
    )
    return {"ok": True, "answer": answer}


@router.post("/interview/feedback")
def interview_feedback(body: InterviewIn, _: CurrentUser):
    if not body.answer or len(body.answer) < 20:
        raise HTTPException(422, "Write at least a few sentences before asking for feedback.")
    keys = ["strengths", "missing", "clarity", "suggestions", "structure", "follow_ups"]

    def go():
        data = _run(f"{COACH}\n{_ctx(body)}\nCandidate answer:\n{body.answer}\n\nReturn JSON with keys "
                    f"{json.dumps(keys)}: strengths, missing, suggestions, structure, follow_ups are string arrays; clarity is a string.")
        if not all(k in data for k in keys):
            raise HTTPException(502, "The coach returned an incomplete response. Try again.")
        return {"ok": True, "data": {k: data[k] for k in keys}}
    return _safe(go)


@router.post("/interview/model-answer")
def interview_model_answer(body: InterviewIn, _: CurrentUser):
    keys = ["key_points", "example", "why", "mistakes", "follow_ups"]

    def go():
        data = _run(f"{COACH}\n{_ctx(body)}\nWrite a suggested answer guide. For behavioral/HR/project questions the example "
                    "must be a generic template with [placeholders], never a made-up personal story; under 150 words. "
                    f"Return JSON with keys {json.dumps(keys)}: key_points, mistakes, follow_ups are string arrays; example and why are strings.")
        if not all(k in data for k in keys):
            raise HTTPException(502, "The coach returned an incomplete response. Try again.")
        return {"ok": True, "data": {k: data[k] for k in keys}}
    return _safe(go)


@router.post("/resume/improve")
def improve_wording(body: WordingIn, user: CurrentUser, db: DB):
    from app.services.subscription_service import require_premium

    require_premium(db, user.id)

    def go():
        data = _run(f"{WORDING}\nType: {body.kind}\n" + (f"Target role: {body.role}\n" if body.role else "") +
                    f'Text:\n{body.text}\n\nReturn {{"text": string}}.')
        text = str(data.get("text", "")).strip()
        return {"ok": True, "text": text} if text else {"ok": False, "error": "No suggestion returned."}
    return _safe(go)


def _build_resume_report(body: ResumeAnalysisIn) -> dict:
    resume = body.resume
    metrics = ai_service.resume_structure_checks(resume)
    personal = resume.get("personal") if isinstance(resume.get("personal"), dict) else {}
    sections = [
        {"type": "summary", "title": "Professional summary", "items": [{"text": resume.get("summary", "")}]},
        {"type": "experience", "title": "Experience", "items": resume.get("experience", [])},
        {"type": "projects", "title": "Projects", "items": resume.get("projects", [])},
        {"type": "skills", "title": "Skills", "items": resume.get("skills", [])},
        {"type": "education", "title": "Education", "items": resume.get("education", [])},
        {"type": "certifications", "title": "Certifications", "items": resume.get("certifications", [])},
        {"type": "achievements", "title": "Achievements", "items": resume.get("achievements", [])},
    ]
    facts = {
        "personal": personal,
        "summary": resume.get("summary", ""),
        "experience": resume.get("experience", []),
        "projects": resume.get("projects", []),
        "skills": resume.get("skills", []),
        "education": resume.get("education", []),
        "certifications": resume.get("certifications", []),
        "achievements": resume.get("achievements", []),
    }
    job = {"title": body.role, "requirements": body.job_description} if body.job_description else None

    def go():
        timeout = get_settings().RESUME_ANALYSIS_TIMEOUT_SECONDS
        intelligence = _run_ai(
            ai_service.resume_intelligence,
            facts,
            sections,
            job,
            timeout_seconds=timeout,
        )
        raw_keywords = intelligence["job_keywords"]
        keywords = [
            item.strip()
            for item in raw_keywords[:50]
            if isinstance(item, str) and item.strip()
        ]
        resume_text = json.dumps(facts, ensure_ascii=True, default=str).casefold()
        covered = [keyword for keyword in keywords if keyword.casefold() in resume_text]
        missing = [keyword for keyword in keywords if keyword.casefold() not in resume_text]
        normalized = []
        for suggestion in intelligence["suggestions"][:20]:
            if not isinstance(suggestion, dict):
                continue
            original = suggestion.get("original")
            suggested = suggestion.get("suggested")
            if not isinstance(suggested, str) or not suggested.strip():
                continue
            normalized.append({
                "section": str(suggestion.get("section", "Resume content"))[:80],
                "original": original if isinstance(original, str) else "",
                "suggested": suggested[:2000],
                "reason": str(suggestion.get("reason", "Improves clarity and relevance."))[:500],
            })
        feedback = [
            item.strip()[:500]
            for item in intelligence["readability_feedback"][:10]
            if isinstance(item, str) and item.strip()
        ]
        return {
            "ok": True,
            "score": metrics["score"],
            "checks": metrics["checks"],
            "suggestions": normalized,
            "readability_feedback": feedback,
            "covered_keywords": covered,
            "missing_keywords": missing,
            "job_description_provided": bool(body.job_description),
            "note": "CareerOS structural readiness rubric only. It is not a score from an employer's ATS.",
        }

    return _safe(go)


def _analysis_payload(usage: ResumeAnalysisUsage) -> dict:
    return {
        **(usage.result or {}),
        "analysis_id": usage.id,
        "created_at": usage.created_at,
        "credit_consumed": usage.credit_consumed,
    }


@router.post("/resume/analyze")
def analyze_resume(body: ResumeAnalysisIn, user: CurrentUser, db: DB):
    resume = db.scalar(
        select(ResumeDocument).where(
            ResumeDocument.id == str(body.resume_id),
            ResumeDocument.user_id == user.id,
        )
    )
    if resume is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Resume not found.")
    analysis_body = ResumeAnalysisIn.model_validate({
        **body.model_dump(),
        "resume": resume.data,
    })

    usage, reused = analysis_usage_service.reserve_analysis(
        db,
        user_id=user.id,
        resume_id=resume.id,
        request_id=str(body.request_id),
    )
    if reused:
        return _analysis_payload(usage)

    try:
        result = _build_resume_report(analysis_body)
        if not result.get("ok"):
            analysis_usage_service.fail_analysis(db, usage.id)
            return result
        usage = analysis_usage_service.complete_analysis(db, usage.id, result)
        return _analysis_payload(usage)
    except Exception:
        db.rollback()
        analysis_usage_service.fail_analysis(db, usage.id)
        raise


@router.get("/resume/{resume_id}/analysis/latest")
def latest_resume_analysis(resume_id: UUID, user: CurrentUser, db: DB):
    resume = db.scalar(
        select(ResumeDocument).where(
            ResumeDocument.id == str(resume_id),
            ResumeDocument.user_id == user.id,
        )
    )
    if resume is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Resume not found.")
    usage = db.scalar(
        select(ResumeAnalysisUsage)
        .where(
            ResumeAnalysisUsage.user_id == user.id,
            ResumeAnalysisUsage.resume_id == resume.id,
            ResumeAnalysisUsage.status == "SUCCEEDED",
        )
        .order_by(ResumeAnalysisUsage.created_at.desc())
        .limit(1)
    )
    return {"analysis": _analysis_payload(usage) if usage else None}


@router.get("/resume/analysis/{analysis_id}")
def get_resume_analysis(analysis_id: UUID, user: CurrentUser, db: DB):
    usage = db.scalar(
        select(ResumeAnalysisUsage).where(
            ResumeAnalysisUsage.id == str(analysis_id),
            ResumeAnalysisUsage.user_id == user.id,
            ResumeAnalysisUsage.status == "SUCCEEDED",
        )
    )
    if usage is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Analysis not found.")
    return _analysis_payload(usage)
