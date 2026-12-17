# Account security migration and rollback

The account security feature adds backend revision `0010` and a separate hosted Supabase migration. Neither migration is applied by this change.

## FastAPI database

Review Alembic history first and confirm the expected current head is `0009`. On an isolated test database, run:

```powershell
cd backend
.\venv\Scripts\python.exe -m alembic upgrade head
```

Revision `0010` adds `users.password_enabled`, adds purpose and nonce fields to one-time OAuth codes, and changes the payment transaction owner FK to nullable `ON DELETE SET NULL`. Google-linked accounts are conservatively backfilled as password-disabled; a successful password login proves the password method and enables it. Existing payment rows are not updated by the migration.

Account deletion runs in one database transaction. It clears the owner reference and free-text failure details on that user's payment transactions, sanitizes actor-linked audit rows, and deletes the user row so owner-scoped FKs cascade. Refund rows remain attached to the preserved transaction for billing reconciliation. Shared catalogs and other users' rows remain.

To roll back before any account deletion, run `alembic downgrade 0009`. If account deletion has detached payment rows, downgrade intentionally stops with an error: restoring a required cascading owner FK would destroy the retained billing evidence or require inventing an owner. Do not delete or reassign those rows to force a rollback.

## Hosted Supabase

Review `frontend/supabase/migrations/20261217090000_secure_account_security.sql`, then apply it only after separate approval. The migration gates existing hosted owner policies on the live Auth identity and session, then installs a service-role-only transactional cleanup RPC for hosted user-owned rows and `auth.users`. The policy gate prevents revoked or deleted sessions from reading or creating owner rows even while their JWT remains unexpired. Deploy `account-security` separately and configure its exact allowed frontend origin. Its service role key must remain in Supabase's server-side secrets.

There is no automatic migration rollback after account deletion. Before deletion begins, disabling the function and dropping the RPC can reverse deployment; afterward, deleted user-owned records and identities cannot be restored without a backup. Back up and validate the hosted project before enabling the feature.
