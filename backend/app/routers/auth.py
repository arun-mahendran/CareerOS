import secrets
import time
import logging
import hashlib
from collections import defaultdict, deque
from urllib.parse import urlencode
from datetime import timedelta

import httpx
from fastapi import APIRouter, HTTPException, Request, status
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, EmailStr, Field
from jose import jwt, jwk
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from app.core.config import get_settings
from app.routers import DB, CurrentUser
from app.schemas.auth import LoginIn, Password, RefreshIn, RegisterIn, TokenOut
from app.services import auth_service
from app.services.maintenance_service import MaintenanceModeHTTPException
from app.models import ConnectedAccount, OAuthLoginCode
from app.utils import utcnow

router = APIRouter(prefix="/auth", tags=["Authentication"])
log = logging.getLogger("careeros.auth")

STATE_COOKIE = "careeros_oauth_state"
GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN = "https://oauth2.googleapis.com/token"
GOOGLE_USERINFO = "https://openidconnect.googleapis.com/v1/userinfo"

# ---- simple per-IP rate limit for sensitive endpoints (single-process; use a shared store when scaling out)
_hits: dict[str, deque] = defaultdict(deque)


def _limit(request: Request, bucket: str, per_minute: int = 10) -> None:
    key = f"{bucket}:{request.client.host if request.client else 'unknown'}"
    now, q = time.monotonic(), _hits[key]
    while q and now - q[0] > 60:
        q.popleft()
    if len(q) >= per_minute:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many attempts. Please wait a minute and try again.")
    q.append(now)


class ForgotIn(BaseModel):
    email: EmailStr


class ResetIn(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    password: Password


class CodeIn(BaseModel):
    code: str = Field(min_length=20, max_length=200)


class ChangePasswordIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=256)
    new_password: Password


class DeleteAccountIn(BaseModel):
    confirmation: str = Field(min_length=1, max_length=16)
    current_password: str | None = Field(default=None, max_length=256)
    google_reauth_code: str | None = Field(default=None, min_length=20, max_length=200)


@router.post("/register", response_model=TokenOut, status_code=status.HTTP_201_CREATED)
def register(body: RegisterIn, db: DB, request: Request):
    _limit(request, "register", 5)
    return auth_service.register(db, body.name, body.email, body.password)


@router.post("/login", response_model=TokenOut)
def login(body: LoginIn, db: DB, request: Request):
    _limit(request, "login", 10)
    return auth_service.login(db, body.email, body.password)


@router.post("/refresh", response_model=TokenOut)
def refresh(body: RefreshIn, db: DB):
    return auth_service.refresh(db, body.refresh_token)


@router.get("/me")
def me(user: CurrentUser):
    return auth_service.user_out(user)


@router.post("/change-password", response_model=TokenOut)
def change_password(body: ChangePasswordIn, user: CurrentUser, db: DB, request: Request):
    _limit(request, "change-password", 5)
    return auth_service.change_password(db, user, body.current_password, body.new_password)


@router.post("/delete-account", status_code=status.HTTP_204_NO_CONTENT)
def delete_account(body: DeleteAccountIn, user: CurrentUser, db: DB, request: Request):
    _limit(request, "delete-account", 5)
    auth_service.delete_account(
        db,
        user,
        confirmation=body.confirmation,
        current_password=body.current_password,
        google_reauth_code=body.google_reauth_code,
    )


@router.post("/google/reauth/start")
def google_reauth_start(user: CurrentUser, db: DB, request: Request):
    _limit(request, "google-reauth", 5)
    settings = get_settings()
    if not settings.google_enabled:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Google reauthentication is not configured")
    if not any(account.provider == "google" for account in user.connected_accounts):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No Google account is connected")
    state, nonce = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
    db.add(OAuthLoginCode(
        code_hash=hashlib.sha256(state.encode()).hexdigest(),
        user_id=user.id,
        expires_at=utcnow() + timedelta(minutes=5),
        purpose="google_reauth_state",
        nonce=nonce,
    ))
    db.commit()
    url = GOOGLE_AUTH + "?" + urlencode({
        "client_id": settings.GOOGLE_CLIENT_ID,
        "redirect_uri": settings.GOOGLE_REDIRECT_URI,
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        "nonce": nonce,
        "max_age": "0",
        "prompt": "login select_account",
    })
    return {"authorization_url": url}


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(user: CurrentUser, db: DB):
    auth_service.logout_everywhere(db, user)


@router.post("/forgot-password", status_code=status.HTTP_202_ACCEPTED)
def forgot_password(body: ForgotIn, db: DB, request: Request):
    _limit(request, "forgot", 5)
    auth_service.forgot_password(db, body.email)
    return {"message": "If an account exists for that email, a reset link has been sent."}


@router.post("/reset-password", status_code=status.HTTP_204_NO_CONTENT)
def reset_password(body: ResetIn, db: DB, request: Request):
    _limit(request, "reset", 10)
    auth_service.reset_password(db, body.token, body.password)


# ---------------- Google OAuth 2.0 (authorization code flow with state) ----------------
@router.get("/google/login")
def google_login():
    s = get_settings()
    if not s.google_enabled:
        return RedirectResponse(f"{s.FRONTEND_URL.rstrip('/')}/auth?error=google_not_configured")
    state = secrets.token_urlsafe(24)
    url = GOOGLE_AUTH + "?" + urlencode({
        "client_id": s.GOOGLE_CLIENT_ID, "redirect_uri": s.GOOGLE_REDIRECT_URI, "response_type": "code",
        "scope": "openid email profile", "state": state, "prompt": "select_account",
    })
    resp = RedirectResponse(url)
    resp.set_cookie(STATE_COOKIE, state, max_age=600, httponly=True, samesite="lax", secure=s.is_production, path="/")
    return resp


@router.get("/google/callback")
def google_callback(request: Request, db: DB, code: str | None = None, state: str | None = None, error: str | None = None):
    s = get_settings()
    front = f"{s.FRONTEND_URL.rstrip('/')}/auth"

    def fail(reason: str):
        destination = f"{front}?maintenance=1" if reason == "maintenance" else f"{front}?error={reason}"
        r = RedirectResponse(destination)
        r.delete_cookie(STATE_COOKIE, path="/")
        return r

    expected = request.cookies.get(STATE_COOKIE)
    reauth_state = db.get(OAuthLoginCode, hashlib.sha256((state or "").encode()).hexdigest()) if state else None
    if reauth_state and reauth_state.purpose == "google_reauth_state":
        def fail_reauth(reason: str):
            return RedirectResponse(f"{s.FRONTEND_URL.rstrip('/')}/profile?googleReauthError={reason}")

        if error or not code or reauth_state.used_at or auth_service.is_expired(reauth_state.expires_at):
            return fail_reauth("cancelled")
        try:
            with httpx.Client(timeout=15) as client:
                token_response = client.post(GOOGLE_TOKEN, data={
                    "code": code,
                    "client_id": s.GOOGLE_CLIENT_ID,
                    "client_secret": s.GOOGLE_CLIENT_SECRET,
                    "redirect_uri": s.GOOGLE_REDIRECT_URI,
                    "grant_type": "authorization_code",
                })
                token_response.raise_for_status()
                token_data = token_response.json()
                id_token = token_data.get("id_token")
                if not id_token:
                    return fail_reauth("verification")
                header = jwt.get_unverified_header(id_token)
                keys_response = client.get("https://www.googleapis.com/oauth2/v3/certs")
                keys_response.raise_for_status()
                key = next(k for k in keys_response.json()["keys"] if k.get("kid") == header.get("kid"))
                verified = jwt.decode(
                    id_token,
                    jwk.construct(key),
                    algorithms=["RS256"],
                    audience=s.GOOGLE_CLIENT_ID,
                    options={"require_exp": True, "require_sub": True},
                )
                if verified.get("iss") not in {"https://accounts.google.com", "accounts.google.com"}:
                    return fail_reauth("verification")
        except Exception:
            return fail_reauth("verification")

        auth_time = verified.get("auth_time")
        if (
            not isinstance(auth_time, int)
            or auth_time > int(utcnow().timestamp())
            or int(utcnow().timestamp()) - auth_time > 300
            or verified.get("nonce") != reauth_state.nonce
        ):
            return fail_reauth("recent_sign_in_required")
        linked = db.scalar(select(ConnectedAccount).where(
            ConnectedAccount.user_id == reauth_state.user_id,
            ConnectedAccount.provider == "google",
            ConnectedAccount.external_id == verified["sub"],
        ))
        if not linked:
            return fail_reauth("wrong_account")
        reauth_state.used_at = utcnow()
        proof = secrets.token_urlsafe(32)
        db.add(OAuthLoginCode(
            code_hash=hashlib.sha256(proof.encode()).hexdigest(),
            user_id=reauth_state.user_id,
            expires_at=utcnow() + timedelta(minutes=5),
            purpose="google_reauth_proof",
        ))
        db.commit()
        return RedirectResponse(f"{s.FRONTEND_URL.rstrip('/')}/profile?googleReauthCode={proof}")

    if error or not code:
        return fail("google_cancelled")
    if not state or not expected or not secrets.compare_digest(state, expected):
        return fail("google_state")
    try:
        with httpx.Client(timeout=15) as client:
            tok = client.post(GOOGLE_TOKEN, data={
                "code": code, "client_id": s.GOOGLE_CLIENT_ID, "client_secret": s.GOOGLE_CLIENT_SECRET,
                "redirect_uri": s.GOOGLE_REDIRECT_URI, "grant_type": "authorization_code",
            })
            tok.raise_for_status()
            info = client.get(GOOGLE_USERINFO, headers={"Authorization": f"Bearer {tok.json()['access_token']}"})
            info.raise_for_status()
            profile = info.json()
    except (httpx.HTTPError, KeyError, ValueError):
        return fail("google_failed")
    if not profile.get("sub") or not profile.get("email") or not profile.get("email_verified"):
        return fail("google_unverified")
    try:
        login_code = auth_service.google_user(db, profile["sub"], profile["email"], profile.get("name", ""), profile.get("picture"))
    except MaintenanceModeHTTPException:
        return fail("maintenance")
    except IntegrityError as exc:
        db.rollback()
        diag = getattr(exc.orig, "diag", None)
        constraint = getattr(diag, "constraint_name", None)
        sqlstate = getattr(exc.orig, "pgcode", None)
        log.warning("Google authentication database conflict: constraint=%s sqlstate=%s", constraint or "unknown", sqlstate or "unknown")
        return fail("google_account_conflict")
    except SQLAlchemyError as exc:
        db.rollback()
        log.warning("Google authentication database failure: type=%s", type(exc).__name__)
        return fail("google_failed")
    except HTTPException:
        return fail("account_disabled")
    r = RedirectResponse(f"{front}?code={login_code}")
    r.delete_cookie(STATE_COOKIE, path="/")
    return r


@router.post("/google/exchange", response_model=TokenOut)
def google_exchange(body: CodeIn, db: DB, request: Request):
    _limit(request, "exchange", 20)
    return auth_service.exchange_code(db, body.code)
