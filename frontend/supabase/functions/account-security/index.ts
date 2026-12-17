import { createClient, type User } from "https://esm.sh/@supabase/supabase-js@2";
import { getPasswordRequirements, PASSWORD_MAX_LENGTH } from "../../../src/lib/password-policy.ts";

function allowedOrigins() {
  return (Deno.env.get("CAREEROS_FRONTEND_ORIGIN") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

function corsHeaders(origin: string | null) {
  const allowed = allowedOrigins();
  return {
    ...(origin && allowed.includes(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function reply(status: number, body: Record<string, unknown>, origin: string | null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
  });
}

function providers(user: User): string[] {
  const fromMetadata = user.app_metadata?.providers;
  return Array.isArray(fromMetadata)
    ? fromMetadata.filter((provider): provider is string => typeof provider === "string")
    : (user.identities ?? []).map((identity) => identity.provider);
}

function authTime(token: string): number | null {
  try {
    const payload = token.split(".")[1];
    if (!payload) return null;
    const decoded = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as { auth_time?: unknown };
    return typeof decoded.auth_time === "number" ? decoded.auth_time : null;
  } catch {
    return null;
  }
}

async function verifyPassword(
  url: string,
  anonKey: string,
  email: string,
  password: string,
  userId: string,
) {
  const passwordClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await passwordClient.auth.signInWithPassword({ email, password });
  if (error || data.user?.id !== userId) throw new Error("Current password is incorrect");
}

Deno.serve(async (request) => {
  const allowed = allowedOrigins();
  const origin = request.headers.get("origin");
  if (!allowed.length) return new Response("Account security is not configured", { status: 503 });
  if (origin && !allowed.includes(origin)) return new Response("Forbidden", { status: 403 });
  const send = (status: number, body: Record<string, unknown>) => reply(status, body, origin);
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (request.method !== "POST") return send(405, { error: "Method not allowed" });

  const authorization = request.headers.get("Authorization") ?? "";
  const accessToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!accessToken) return send(401, { error: "Authentication required" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey) return send(503, { error: "Account security is not configured" });

  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser(accessToken);
  const user = authData.user;
  if (authError || !user) return send(401, { error: "Authentication required" });

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return send(400, { error: "Invalid request" });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return send(400, { error: "Invalid request" });
  }

  const userProviders = providers(user);
  const passwordEnabled = userProviders.includes("email");

  if (body.action === "change_password") {
    const currentPassword = body.current_password;
    const newPassword = body.new_password;
    if (!passwordEnabled || !user.email) {
      return send(400, { error: "Password sign-in is not available for this account" });
    }
    if (
      typeof currentPassword !== "string" || currentPassword.length === 0 || currentPassword.length > 256 ||
      typeof newPassword !== "string"
    ) return send(400, { error: "Current and new passwords are required" });
    if (
      Array.from(newPassword).length > PASSWORD_MAX_LENGTH ||
      !getPasswordRequirements(newPassword).valid
    ) return send(422, { error: "The new password does not meet the required policy" });
    if (currentPassword === newPassword) {
      return send(422, { error: "Choose a password different from your current password" });
    }
    try {
      await verifyPassword(supabaseUrl, anonKey, user.email, currentPassword, user.id);
    } catch {
      return send(400, { error: "Current password is incorrect" });
    }
    const { error: updateError } = await adminClient.auth.admin.updateUserById(user.id, {
      password: newPassword,
    });
    if (updateError) return send(500, { error: "Password could not be changed. Please try again." });
    // Keep this device's session while invalidating sessions on other devices.
    const { error: revokeError } = await adminClient.auth.admin.signOut(accessToken, "others");
    if (revokeError) {
      return send(503, { error: "Password changed, but other sessions could not be revoked. Please sign out of other devices manually." });
    }
    return send(200, { ok: true });
  }

  if (body.action === "delete_account") {
    if (typeof body.confirmation !== "string" || body.confirmation !== "DELETE") {
      return send(422, { error: "Type DELETE to confirm account deletion" });
    }
    if (passwordEnabled) {
      const currentPassword = body.current_password;
      if (!user.email || typeof currentPassword !== "string" || currentPassword.length === 0 || currentPassword.length > 256) {
        return send(400, { error: "Current password is required" });
      }
      try {
        await verifyPassword(supabaseUrl, anonKey, user.email, currentPassword, user.id);
      } catch {
        return send(400, { error: "Current password is incorrect" });
      }
    } else {
      const verifiedAt = authTime(accessToken);
      const googleConnected = userProviders.includes("google");
      if (!googleConnected || !verifiedAt || verifiedAt > Date.now() / 1000 || Date.now() / 1000 - verifiedAt > 300) {
        return send(401, { error: "Complete recent Google reauthentication before deleting your account" });
      }
    }
    const { error: deletionError } = await adminClient.rpc("delete_careeros_account", {
      target_user_id: user.id,
    });
    if (deletionError) return send(500, { error: "Account deletion could not be completed. Please try again." });
    return send(200, { ok: true });
  }

  return send(400, { error: "Unsupported account security action" });
});
