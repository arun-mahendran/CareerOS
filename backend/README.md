# CareerOS API (FastAPI + SQLAlchemy + PostgreSQL)

## Candidate onboarding and hosted fallback

When `VITE_API_URL` is configured, FastAPI/PostgreSQL owns registration, role selection and onboarding. New candidate profiles have a null `target_role` and `onboarded=false` until the authenticated onboarding endpoint saves both in one transaction. Existing profiles are marked complete by Alembic revision `0008_candidate_onboarding` without changing saved roles.

When `VITE_API_URL` is absent, the legacy hosted Supabase/Lovable path remains active. It keeps its existing registration, profile schema and navigation behavior; it does not use the FastAPI onboarding gate because the hosted profile schema has no `onboarded` field. No Supabase schema or policy is changed by the FastAPI onboarding feature. Removing that fallback requires migrating its auth, database, server-function and Lovable OAuth/AI dependencies first.

```
React (Vite, port 8080) ──REST /api/v1──▶ FastAPI (port 8000) ──SQLAlchemy──▶ PostgreSQL
                                               ├──▶ Google OAuth 2.0 (server-side code flow)
                                               └──▶ Gemini (server-side only)
```

## 1. Create the database (Windows)
Install PostgreSQL, then in **SQL Shell (psql)** or pgAdmin:
```sql
CREATE DATABASE careeros_db ENCODING 'UTF8';
```

## 2. Configure
```powershell
cd backend
notepad .env
```
Create/edit `.env` with `DATABASE_URL`, a long random `JWT_SECRET_KEY` (32+ characters), `GEMINI_API_KEY`,
`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, and `ADMIN_EMAIL` / `ADMIN_PASSWORD`.
For Test Mode checkout, also set the Test Mode `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`.
`.env` is git-ignored — never commit it.

### Subscriptions and Razorpay

The free analysis allowance is backend-owned (`FREE_RESUME_ANALYSIS_CREDITS`, default `3`). Premium costs a fixed INR 99 for one month of access and is a one-time payment with no automatic renewal.

- `FREE_RESUME_ANALYSIS_CREDITS` (default `3`)
- `RAZORPAY_KEY_ID`
- `RAZORPAY_KEY_SECRET`
- `RAZORPAY_WEBHOOK_SECRET` (optional; required only for webhooks)

Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` on the API server to enable checkout. Never put the
secret in frontend settings. Without these keys, the plan and usage screens remain available, but
order creation and verification fail closed; no payment is simulated.
The webhook secret is only needed if you configure the optional webhook URL
`https://<api-host>/api/v1/subscription/webhooks/razorpay` for `payment.captured` and refund events
(`refund.created`, `refund.processed`, `refund.failed`, and `refund.speed_changed`). Only signed webhook metadata is stored;
card numbers, CVV, UPI PINs, and Razorpay secrets are never persisted.

For local Test Mode, create Test Mode API keys in the Razorpay Dashboard and set them in the backend
`.env`; do not use Live Mode keys. Start PostgreSQL and the backend using the steps below, then start
the frontend with `VITE_API_URL=http://localhost:8000/api/v1`. Sign in, open **Premium**, and choose
**Upgrade to Premium**. To test successful checkout, select UPI and use `success@razorpay`; for a
failed payment use `failure@razorpay`. To test cancellation, close the Razorpay Checkout modal before
completing payment. CareerOS confirms payment server-side before granting Premium. Each successful
INR 99 payment grants one month of Premium; users must manually pay again to extend access. See the
[Razorpay Test UPI ID documentation](https://razorpay.com/docs/payments/payments/test-upi-details/).

The admin **Payments** page and `GET /api/v1/admin/payments` report verified transactions, premium
access, and recorded refunds. The API classifies mode from the server-configured Razorpay key ID
prefix (`rzp_test_` or `rzp_live_`), not from browser input. Live and Test totals are calculated
separately; only verified successful payments contribute to paid totals, processed refunds reduce
net revenue, and failed/pending or unclassified legacy payments are excluded from Live revenue.
Client-reported checkout failures remain pending until the server confirms payment; browser status
callbacks cannot turn an order into a verified failure or success.
After deploying a schema update, run `alembic upgrade head`; existing transactions with no persisted
mode remain unclassified rather than being guessed as Live or Test.

### Google sign-in (local)
Google Cloud Console → APIs & Services → Credentials → your **OAuth client ID (Web application)**:
- Authorized JavaScript origins: `http://localhost:8080`
- Authorized redirect URIs: `http://localhost:8000/api/v1/auth/google/callback` (must equal `GOOGLE_REDIRECT_URI`)

Flow: the button opens `/api/v1/auth/google/login` → Google → `/auth/google/callback` (state cookie checked,
code exchanged server-side, verified email required) → redirect to `FRONTEND_URL/auth?code=<one-time code>` →
the app exchanges the code (valid 2 minutes, single use) for tokens.

## 3. Install, migrate, seed, run
```powershell
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
alembic upgrade head          # creates/updates all tables
python -m app.seed            # configured admin account only; no demo records
uvicorn app.main:app --reload --port 8000
```
Docs: http://localhost:8000/docs · Health: http://localhost:8000/api/v1/health

Schema change? Edit models, then `alembic revision --autogenerate -m "describe change"` and `alembic upgrade head`.

## Auth
`POST /auth/register` · `POST /auth/login` · `POST /auth/refresh` · `GET /auth/me` · `POST /auth/logout`
(revokes all refresh tokens) · `POST /auth/forgot-password` · `POST /auth/reset-password` ·
`GET /auth/google/login` · `GET /auth/google/callback` · `POST /auth/google/exchange`.
Passwords are bcrypt-hashed. Login/register/reset are rate-limited per IP. Roles (CANDIDATE / ADMIN) are read
from the database on every request; there is no public admin signup.
Password reset emails use SMTP_* settings; without SMTP in development the link is printed in the server console.

## Workspace data used by the screens
`/api/v1/data/{resumes|saved_jobs|roadmap_progress|roadmap_preferences|roadmap_study_logs|user_skills|learning_resource_progress|interview_sessions|profiles}`
— GET (list, `eq.<col>`, `order`, `limit`), POST (create), PUT (upsert), PATCH (update), DELETE.
The owner is always the signed-in user; client-sent `user_id` is ignored.

## AI and subscription usage

The authenticated CareerOS assistant uses `GET /api/v1/ai/assistant/status` to report whether
`GEMINI_API_KEY` is configured and `POST /api/v1/ai/assistant` for bounded, multi-turn career guidance.
It reuses the server-side Gemini provider, does not read profile or resume records, and does not consume
resume-analysis credits. The assistant uses only details explicitly shared in the conversation. Its provider
request timeout defaults to 60 seconds and can be overridden with the backend-only
`ASSISTANT_TIMEOUT_SECONDS` setting; a provider timeout returns HTTP 504 rather than a generic 502.
Assistant calls make one provider attempt and cap generated output at 1,024 tokens; retries are explicit in the UI.

`POST /api/v1/ai/resume/analyze` requires an owned `resume_id` and unique `request_id`. It reserves a free
analysis transactionally, consumes a credit only after a successful result, and persists the report so
reopening it with `GET /api/v1/ai/resume/{resume_id}/analysis/latest` does not use another credit.
`GET /api/v1/subscription/status`, `/usage`, `/plans`, and `/payments` expose account-owned status,
analysis history, configured plans, and verified transactions. Checkout uses
`POST /api/v1/subscription/payments/order` and `/payments/verify`; the signed Razorpay webhook endpoint
is `/api/v1/subscription/webhooks/razorpay`. `POST /api/v1/subscription/cancel` cancels renewal.

Resume wording enhancement, AI job-specific tailoring, and AI skill-gap actions require active Premium.
The resume analysis endpoint remains available to free users while credits remain. Other signed-in AI
interview endpoints use the existing behavior. If Gemini isn't configured or fails, the response is
`{"ok": false, "error": ...}` — no fake output.

## Errors
Every error is `{"error": {"status", "message", "details?"}}`. Internal errors are logged, never returned.

## Deploying
Host on any Python host (Render, Railway, a VM): set the same env vars with `APP_ENV=production`,
your real `FRONTEND_URL`/`CORS_ORIGINS`, and `GOOGLE_REDIRECT_URI=https://<api-host>/api/v1/auth/google/callback`
(also add it in Google Cloud). Run `alembic upgrade head` on deploy, start with
`uvicorn app.main:app --host 0.0.0.0 --port $PORT`. Then set `VITE_API_URL=https://<api-host>/api/v1` for the frontend.

## Real job aggregation

CareerOS collects listings only from official public job-board APIs: Greenhouse
(`boards-api.greenhouse.io/v1/boards/{board}/jobs`), Lever (`api.lever.co/v0/postings/{site}`, EU supported)
and Ashby (`api.ashbyhq.com/posting-api/job-board/{board}`). Nothing is scraped or guessed.

1. Run migrations: `alembic upgrade head` (adds source configuration, discovery timestamps, notification de-duplication).
2. Sign in as admin → **Job Sources** → *Add a company board*: pick the provider, enter the board identifier from the
   company's careers URL (e.g. `boards.greenhouse.io/airbnb` → `airbnb`) and the company name.
3. Click **Test** (fetches without saving) then **Sync now**. A board is "Healthy/monitored" only after a successful sync.
4. Start the background worker in a second terminal (Windows: `.venv\Scripts\activate` first):
   `python -m app.worker` — syncs every enabled board every `JOB_SYNC_INTERVAL_MINUTES` (default 30).
   `python -m app.worker --once` runs a single pass (for cron / Task Scheduler). Run exactly one worker in production;
   a database lock stops duplicates and Uvicorn reloads never start a scheduler.

Rules: jobs are keyed by (source, external id) so repeat syncs never duplicate; "NEW" means first discovered by
CareerOS within `NEW_JOB_WINDOW_HOURS`; a failed fetch never removes jobs; a job is marked expired only after it has
been missing from successful fetches for 6 hours; followers of a company get one notification per new job.
No demo listings or demo candidate are seeded. Migration `0004_remove_demo_data` permanently removes the legacy demo source, its listings and the old demo candidate while preserving real records.

Admin API: `GET/POST /api/v1/admin/job-sources`, `PUT /admin/job-sources/{id}`, `POST /admin/job-sources/{id}/test`,
`POST /admin/job-sources/{id}/sync`, `POST /admin/job-sources/sync-all`. Candidate API: `GET /api/v1/opportunities`
(filters: q, location, mode, remote, employment_type, skill, company_id, sort, page, page_size).

Tests: `pytest tests` (offline); `LIVE_BOARD_TESTS=1 pytest tests/test_job_sync.py` also calls the real boards.
