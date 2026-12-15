# CareerOS development guide

## 1. Project overview and objectives
CareerOS helps candidates discover jobs, track applications, improve resumes, plan learning and practice interviews. Admins manage users, job sources, payments and platform settings. Preserve existing workflows and data unless the task explicitly changes them.

## 2. Verified technology stack
- `frontend/package.json` requires Node.js >=22.14.0 and npm >=10.9.2 and declares npm 10.9.2. The UI uses React 19, TypeScript 5, TanStack Start, Router and Query, Vite 8, Tailwind CSS 4 and Radix UI.
- `backend/requirements.txt` pins FastAPI 0.115.6, Uvicorn 0.32.1, Pydantic 2.14.4, SQLAlchemy 2.0.36, psycopg2-binary 2.9.10 and Alembic 1.14.0. Use PostgreSQL for backend schema work. No Python runtime version is pinned.

## 3. Repository structure and system architecture
- Start at `frontend/src/services/backend.ts`. A configured `VITE_API_URL` selects FastAPI via `api.ts` (base ends in `/api/v1`). Without it, the hosted path uses Supabase and Lovable. Trace both paths before changing shared contracts.
- `backend/app/main.py` registers routers, middleware and exception handlers. `app/worker.py` runs job sync separately. Deployment guidance in `backend/README.md` uses Alembic, Uvicorn and one worker. Never start sync from web requests or reload hooks.
- `frontend/vite.config.ts` uses the Lovable preset with Nitro and `src/server.ts` for SSR errors. Avoid duplicating preset plugins or changing deployment targets incidentally.

## 4. General coding standards
Before adding a feature, inspect existing implementations and tests across the affected layers. Reuse or extend components, endpoints, database models, services and utilities to avoid duplicates. Match local naming, types and formatting. Keep functions focused, avoid unrelated cleanup and skip speculative abstractions. Explain why an architectural change is needed before introducing it.
- Do not introduce offline data storage, push notifications or background synchronization without explicit approval.

## 5. Frontend development
- Work in `frontend/src`. Use file routes under `routes/`, including `_authenticated/` and its admin layout. Do not hand-edit `routeTree.gen.ts`.
- Preserve theme, layout, styling and interactions unless a redesign is requested. Reuse `components/ui`, existing shells, `styles.css` and domain helpers in `lib/`. Check mobile layouts, labels, keyboard navigation and focus.
- Use the service facade for auth, data and AI. Handle loading, empty, success and error states. Keep browser-only APIs safe during SSR.
- Maintain compatibility with browser and installed PWA environments using the existing shared application codebase; do not duplicate features specifically for the PWA.
- Preserve the web app manifest, service worker, installation manager, offline fallback, application update mechanism and build-specific service worker versioning. Do not modify this PWA infrastructure unless a feature genuinely requires it.
- Keep new features responsive across desktop, tablet and mobile devices.

## 6. Backend development
In `backend/app`, use `routers/` for HTTP concerns, Pydantic schemas for input validation, `services/` for reusable business logic and `models/` for persistence. Reuse the injected `DB` session from `routers/__init__.py`. Keep related writes atomic and roll back failed transactions.

## 7. Database and migrations
- For FastAPI, register model changes in Alembic's `Base.metadata` via the model imports. From `backend/` against an isolated development database, run `alembic revision --autogenerate -m "describe change"`. Review revision links, constraints, defaults, backfills and downgrade behavior before `alembic upgrade head`. Check generated SQL for data loss.
- Inspect `frontend/drizzle/schema.ts`, `frontend/drizzle/migrations/`, `frontend/supabase/migrations/` and `frontend/database/schema.sql` for hosted changes. Confirm the applicable migration history before editing. Keep row-level policies intact. Never apply both backend histories blindly.
- Require explicit authorization for production database access or destructive operations. Use isolated test databases or mocks.

## 8. API development
Preserve methods, paths, payload shapes, status codes and client mappings unless a breaking change is explicitly approved. Validate path, query and body values. Follow `main.py` for validation (422) and conflicts (409). Check consumers in both `api.ts` and `backend.ts` when changing a response.

## 9. Authentication and authorization
- Enforce access server-side with `CurrentUser` or `AdminUser`. Scope reads and writes to the owner and check premium entitlements on the server. UI guards alone cannot authorize requests.
- Preserve bcrypt hashing, JWT access/refresh separation, expiry, active-user and token-version checks in `core/security.py` and `services/auth_service.py`. Keep Google sign-in code exchange and reset flows protected.
- Preserve refresh coordination, logout and idle expiry in the client. Verify hosted identities in protected server functions and retain Supabase access policies. Test missing authentication (401), role denial (403) and cross-user access.
- Preserve authentication, authorization, Premium restrictions and maintenance-mode enforcement when the application runs in standalone PWA mode.

## 10. Security and privacy
Never inspect real env files or secret values. Use safe examples when available and configuration declarations for setting names. Never hardcode, print, commit or send secrets to the browser. Treat all `VITE_*` values as public.
Minimize collection and disclosure of resumes, interview answers and contact data. Use least privilege, bound inputs, parameterize queries and treat external content as untrusted. Preserve CORS, maintenance controls and authentication even in tests.
- Never cache sensitive API responses, authentication tokens, personal information or authenticated HTML through the service worker.

## 11. AI integrations
FastAPI uses Google Gemini via `backend/app/services/ai_service.py`. Hosted resume and interview server functions use the Lovable AI gateway. Keep credentials server-side. Minimize submitted data, separate user content from instructions and validate generated types, ranges and allowed actions before use. Preserve analysis reservations and credit accounting in `analysis_usage_service.py`. Avoid duplicate model calls and test failure recovery.

## 12. External services
- Preserve job normalization and deduplication for Greenhouse, Lever and Ashby in `services/job_providers.py` and the sync flow. Bound timeouts, respect rate limits and retry only safe operations. Handle outages explicitly for AI, boards, Google sign-in and reset email.
- Keep Razorpay verification in `backend/app/routers/subscription.py`. Verify signatures, order ownership, amount and payment state before granting premium. Ensure repeated capture or refund events cannot double-apply changes. Never trust a checkout redirect as proof.

## 13. Dependency management
Use npm with `frontend/package-lock.json` and preserve package overrides. Keep Python dependencies pinned in `backend/requirements.txt`. Prefer existing libraries and utilities. Before adding a dependency, explain why existing options fall short and review compatibility and security. Avoid unrelated upgrades and lockfile churn. Obtain explicit approval before any major version upgrade. Install only for the affected project.

## 14. Error handling and logging
Use the FastAPI error envelope `{ "error": { "status": 422, "message": "..." } }` with optional `details` and `code`. Preserve maintenance responses and client `ApiError` handling. Log sanitized operational context. Keep traces, raw request bodies, tokens and provider payloads out of user responses and sensitive data out of logs.

## 15. Testing and verification
Run commands from the indicated directory in a clean environment with safe test configuration.

| Directory | Setup and local use | Checks |
| --- | --- | --- |
| `frontend/` | `npm ci` for locked installs or documented `npm install`, then `npm run dev` | `npm run lint`, `npm test` (Vitest, jsdom, Testing Library), `npm run build` |
| `backend/` | `python -m venv venv`, activate it, then `pip install -r requirements.txt`. After isolated migrations use `uvicorn app.main:app --reload --port 8000` | Install pytest separately with `python -m pip install pytest` if missing, then `pytest tests`. No separate backend build or lint command is configured. |

- Frontend scripts also include `npm run test:watch`, `npm run build:dev` and `npm run preview` after building. `npm run format` rewrites the tree, so avoid it for narrow changes.
- For application changes, run relevant automated tests and check adjacent flows. Add regression coverage in `frontend/src/test/` or `backend/tests/`. Use existing SQLite fixtures or mocks where suitable. Verify PostgreSQL-specific migrations separately.
- Verify PWA compatibility when changes affect routing, authentication, caching, deployment or application initialization.
- Mock providers or use isolated test credentials with outbound effects blocked. Leave `LIVE_BOARD_TESTS` unset. Never trigger real payments, emails, syncs or other external effects in automated tests. Never weaken valid tests or security checks to get a pass.

## 16. Performance and scalability
Bound list queries, watch for per-row database calls and check indexes against actual filters. Reuse Query caches and invalidate affected data after writes. Preserve worker locking and notification deduplication. Check retry behavior before adding network calls.

## 17. Git and change management
Verify repository, branch, base commit and working tree first. In Codex Local and Cloud, respect the user's explicitly selected working branch and preserve all uncommitted changes. Never automatically switch branches, reset files, stash changes or overwrite user edits.
For local development, work directly in `D:\Projects\CareerOS` on `main`. Do not create branches, worktrees or duplicate project directories without explicit user approval. If another branch is checked out, ask before switching to `main`.
Keep diffs focused and exclude secrets, caches and unnecessary build output. Do not automatically commit, push or merge. Require explicit authorization for destructive Git actions.

## 18. Task execution and completion
Apply this guide in Local and Cloud and check for narrower instructions in touched directories. Clarify material ambiguity before proceeding. For complex or multi-file tasks, outline a concise plan before editing. Identify affected components, risks and required checks. Skip formal planning for simple, single-file changes.

Review `git status --short`, `git diff --check` and the complete diff, including staged and untracked files. Report changed files, behavior, review diff, exact checks and results, skipped checks with reasons, assumptions and residual risks. Separate confirmed baseline failures from regressions and flag uncertain causes. Claim success only for checks actually run and passed.
Do not claim production readiness based solely on implementation or passing automated tests. Report any outstanding integration checks, security reviews, deployment steps and manual verification.
