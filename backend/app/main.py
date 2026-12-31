import logging
import re

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.routers import ai, data, admin, admin_analytics, analytics, applications, auth, companies, interviews, jobs, maintenance, notifications, resumes, roadmap, skills, subscription, users
from app.services.maintenance_service import DEFAULT_MAINTENANCE_MESSAGE, MaintenanceModeHTTPException, get_platform_settings, maintenance_payload

log = logging.getLogger("careeros")


class OAuthAccessLogFilter(logging.Filter):
    """Redact credentials that Uvicorn would otherwise include in request URLs."""

    _sensitive = re.compile(r"([?&](?:code|state|access_token|refresh_token|googleReauthCode)=)[^&\s]+", re.IGNORECASE)

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.args, tuple) and len(record.args) >= 3 and isinstance(record.args[2], str):
            args = list(record.args)
            args[2] = self._sensitive.sub(r"\1[REDACTED]", args[2])
            record.args = tuple(args)
        return True


logging.getLogger("uvicorn.access").addFilter(OAuthAccessLogFilter())
settings = get_settings()

app = FastAPI(
    title="CareerOS API",
    version="1.0.0",
    docs_url="/docs",
    openapi_tags=[{"name": n} for n in (
        "Authentication", "Users", "Jobs", "Companies", "Skill Gap", "Roadmap", "Resources", "Resumes",
        "Interviews", "Applications", "Calendar", "Notifications", "Analytics", "AI", "Subscription", "Admin")],
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.middleware("http")
async def enforce_maintenance_mode(request: Request, call_next):
    path = request.url.path
    if (
        request.method == "OPTIONS"
        or path == "/api/v1/health"
        or path == "/api/v1/system/maintenance"
        or path == "/api/v1/subscription/webhooks/razorpay"
        or (request.method == "GET" and path == "/api/v1/notifications/unread-count")
        # The replacement count refresh has the same authenticated role check as GET.
        or (request.method == "POST" and path == "/api/v1/notifications/refresh-unread-count")
        or path == "/api/v1/admin"
        or path.startswith("/api/v1/admin/")
        or path == "/api/v1/auth"
        or path.startswith("/api/v1/auth/")
    ):
        return await call_next(request)

    with SessionLocal() as db:
        request.state.db = db
        try:
            settings = get_platform_settings(db)
            state = maintenance_payload(settings)
        except Exception:
            log.exception("Unable to load maintenance settings")
            return JSONResponse(
                status_code=503,
                content={"error": {"status": 503, "message": "CareerOS service status is temporarily unavailable.", "code": "SERVICE_STATUS_UNAVAILABLE"}},
            )

        if state["enabled"]:
            return JSONResponse(
                status_code=503,
                content={
                    "error": {
                        "status": 503,
                        "message": state["message"] or DEFAULT_MAINTENANCE_MESSAGE,
                        "code": "MAINTENANCE_MODE",
                        "details": {**state, "rejected_before_handler": True},
                    }
                },
            )
        return await call_next(request)


# ---- Consistent error shape: {"error": {"status": int, "message": str, "details"?: any}} ----
def _err(status: int, message: str, details=None, code: str | None = None) -> JSONResponse:
    body = {"error": {"status": status, "message": message}}
    if details is not None:
        body["error"]["details"] = details
    if code is not None:
        body["error"]["code"] = code
    return JSONResponse(status_code=status, content=body)


@app.exception_handler(HTTPException)
async def http_error(_: Request, exc: HTTPException):
    if isinstance(exc, MaintenanceModeHTTPException):
        return _err(exc.status_code, str(exc.detail), exc.maintenance_state, "MAINTENANCE_MODE")
    return _err(exc.status_code, str(exc.detail))


@app.exception_handler(RequestValidationError)
async def validation_error(_: Request, exc: RequestValidationError):
    details = [{"field": ".".join(str(p) for p in e["loc"][1:]), "message": e["msg"]} for e in exc.errors()]
    return _err(422, "Some fields are invalid", details)


@app.exception_handler(IntegrityError)
async def integrity_error(_: Request, exc: IntegrityError):
    diag = getattr(exc.orig, "diag", None)
    constraint = getattr(diag, "constraint_name", None)
    sqlstate = getattr(exc.orig, "pgcode", None)
    log.warning("Integrity error: constraint=%s sqlstate=%s", constraint or "unknown", sqlstate or "unknown")
    return _err(409, "This conflicts with existing data")


@app.exception_handler(SQLAlchemyError)
async def db_error(request: Request, exc: SQLAlchemyError):
    log.exception("Database error while handling %s %s", request.method, request.url.path)
    return _err(500, "Something went wrong. Please try again.")


@app.exception_handler(Exception)
async def unhandled(_: Request, exc: Exception):
    log.exception("Unhandled error")
    return _err(500, "Something went wrong. Please try again.")


for r in (auth.router, maintenance.router, users.router, jobs.router, jobs.opportunities, companies.router, skills.router, roadmap.router, roadmap.resources,
          resumes.router, interviews.router, applications.router, notifications.router, notifications.calendar,
          analytics.router, analytics.dashboard, admin.router, admin_analytics.router, data.router, ai.router,
          subscription.router):
    app.include_router(r, prefix="/api/v1")


@app.get("/api/v1/health", tags=["Admin"])
def health():
    return {"status": "ok"}
