# Account security function

This function handles hosted-mode password changes and account deletion. It must be deployed with Supabase's normal JWT verification enabled. It validates the signed-in user server-side and never accepts a user ID from the browser.

## Deployment prerequisites

1. Review and separately approve/apply `supabase/migrations/20261217090000_secure_account_security.sql`. The migration adds a live-identity and live-session check to the existing owner RLS policies and installs an RPC that removes only rows owned by the confirmed user and then deletes the matching `auth.users` identity in one PostgreSQL transaction. Supabase access JWTs can remain cryptographically valid until their expiry, but the new RLS check blocks revoked sessions from reading or writing owner-scoped CareerOS rows. Public catalog data can remain accessible until token expiry.
2. Deploy the function: `supabase functions deploy account-security`.
3. Set `CAREEROS_FRONTEND_ORIGIN` to the exact trusted web/PWA origin. Multiple trusted origins may be comma-separated. Do not use `*`.
4. Supabase provides `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` to the function runtime. Keep the service role key server-side; never configure it as a `VITE_*` value.

Google-only account deletion requires a newly issued Google session with an `auth_time` no more than five minutes old. The frontend requests `prompt=login` and `max_age=0`; the function verifies the signed-in Supabase user and the recent-authentication claim before invoking the owner cleanup RPC.

Password changes verify the supplied current password using a separate non-persistent Supabase client, apply the shared CareerOS password policy, update the password through the server-side Admin API, and revoke other sessions. Account deletion for email/password accounts verifies the current password in the same way.

No migration or function deployment is performed by the source change itself.
