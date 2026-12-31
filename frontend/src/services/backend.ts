/**
 * Single switch between the two backends.
 *
 * - When VITE_API_URL is set (local / self-hosted): every sign-in, data read/write and AI call goes to the
 *   FastAPI server through src/services/api.ts. The built-in backend is never contacted.
 * - When it is not set (the hosted preview): the built-in backend is used.
 *
 * Pages and data modules only import `auth`, `db` and `ai` from here, never a backend client directly.
 */
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import type { AssistantMessage, AssistantReply, AssistantStatus } from "@/lib/ai/assistant.types";
import { API_BASE, ApiError, api as apiClient, request, tokens, type ApiUser } from "./api";

export const USE_API = !!API_BASE;

async function throwCloudFunctionError(error: unknown): Promise<never> {
  if (error && typeof error === "object" && "context" in error) {
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
      let message: string | null = null;
      try {
        const body = (await context.clone().json()) as { error?: unknown };
        if (typeof body.error === "string") message = body.error;
      } catch {
        /* use the connector's generic error below when no safe message is available */
      }
      if (message) throw new Error(message);
    }
  }
  throw error instanceof Error ? error : new Error("Account security request failed.");
}

export const onboarding = {
  complete: (targetRole: string) => {
    if (!USE_API) throw new Error("Onboarding is unavailable in the legacy hosted workspace.");
    return apiClient.profile.completeOnboarding(targetRole);
  },
};

export type AppUser = {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  target_role: string | null;
  onboarded: boolean;
  role: "admin" | "candidate";
  created_at: string | null;
  authentication_providers: string[];
  password_enabled: boolean;
};

// ------------------------------------------------------------------ auth

type Listener = () => void;
const listeners = new Set<Listener>();
const emit = () => listeners.forEach((l) => l());

let apiUserCache: Promise<AppUser | null> | null = null;
let localSignOutInProgress = false;
const fromApi = (u: ApiUser): AppUser => ({
  id: u.id,
  email: u.email,
  full_name: u.full_name,
  avatar_url: u.avatar_url,
  target_role: u.target_role ?? null,
  onboarded: u.onboarded,
  role: u.role === "ADMIN" ? "admin" : "candidate",
  created_at: u.created_at ?? null,
  authentication_providers: u.authentication_providers ?? [],
  password_enabled: u.password_enabled ?? false,
});

async function cloudUser(): Promise<AppUser | null> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  const u = data.user;
  const meta = u.user_metadata ?? {};
  const [{ data: p }, { data: isAdmin }] = await Promise.all([
    supabase.from("profiles").select("full_name, target_role").eq("id", u.id).maybeSingle(),
    supabase.rpc("has_role", { _user_id: u.id, _role: "admin" }),
  ]);
  return {
    id: u.id,
    email: u.email ?? "",
    full_name: (p?.full_name ?? meta["full_name"] ?? meta["name"] ?? null) as string | null,
    avatar_url: (meta["avatar_url"] ?? meta["picture"] ?? null) as string | null,
    target_role: p?.target_role ?? null,
    // The legacy hosted profile schema has no onboarding field; keep its existing navigation flow.
    onboarded: true,
    role: isAdmin ? "admin" : "candidate",
    created_at: u.created_at ?? null,
    authentication_providers: Array.isArray(u.app_metadata?.["providers"])
      ? u.app_metadata["providers"].filter(
          (provider): provider is string => typeof provider === "string",
        )
      : (u.identities ?? []).map((identity) => identity.provider),
    password_enabled: (Array.isArray(u.app_metadata?.["providers"])
      ? u.app_metadata["providers"]
      : (u.identities ?? []).map((identity) => identity.provider)
    ).includes("email"),
  };
}

export const auth = {
  /** Current user, verified by the backend. null when signed out. */
  async getUser(): Promise<AppUser | null> {
    if (localSignOutInProgress) return null;
    if (!USE_API) return cloudUser();
    if (!tokens.access && !tokens.refresh) return null;
    apiUserCache ??= request<ApiUser>("/auth/me").then(fromApi, () => {
      tokens.clear();
      return null;
    });
    const u = await apiUserCache;
    if (!u) apiUserCache = null;
    return u;
  },
  async hasSession() {
    if (localSignOutInProgress) return false;
    if (!USE_API) return !!(await supabase.auth.getSession()).data.session;
    return !!(tokens.access || tokens.refresh);
  },
  async validateSession() {
    auth.invalidate();
    const user = await auth.getUser();
    if (!user) throw new Error("Your session has expired. Please sign in again.");
    return user;
  },
  async isAdmin() {
    return (await auth.getUser())?.role === "admin";
  },
  async signIn(email: string, password: string) {
    if (!USE_API) {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      localSignOutInProgress = false;
      return;
    }
    const r = await request<{ access_token: string; refresh_token: string }>("/auth/login", {
      method: "POST",
      body: { email, password },
      auth: false,
    });
    tokens.set(r.access_token, r.refresh_token);
    localSignOutInProgress = false;
    apiUserCache = null;
    emit();
  },
  /** Returns true when the account must confirm its email before signing in. */
  async signUp(name: string, email: string, password: string): Promise<boolean> {
    if (!USE_API) {
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: window.location.origin + "/dashboard",
          data: { full_name: name },
        },
      });
      if (error) throw error;
      localSignOutInProgress = false;
      return true;
    }
    const r = await request<{ access_token: string; refresh_token: string }>("/auth/register", {
      method: "POST",
      body: { name, email, password },
      auth: false,
    });
    tokens.set(r.access_token, r.refresh_token);
    localSignOutInProgress = false;
    apiUserCache = null;
    emit();
    return false;
  },
  async requestPasswordReset(email: string) {
    if (!USE_API) {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin + "/reset-password",
      });
      if (error) throw error;
      return;
    }
    await request("/auth/forgot-password", { method: "POST", body: { email }, auth: false });
  },
  /** `token` comes from the emailed link in FastAPI mode. */
  async updatePassword(password: string, token?: string | null) {
    if (!USE_API) {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      return;
    }
    if (!token) throw new Error("This reset link is invalid or has expired. Request a new one.");
    await request("/auth/reset-password", {
      method: "POST",
      body: { token, password },
      auth: false,
    });
  },
  async changePassword(currentPassword: string, newPassword: string) {
    if (USE_API) {
      const result = await apiClient.auth.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      tokens.set(result.access_token, result.refresh_token);
      apiUserCache = Promise.resolve(fromApi(result.user));
      emit();
      return;
    }
    const { data, error } = await supabase.functions.invoke("account-security", {
      body: {
        action: "change_password",
        current_password: currentPassword,
        new_password: newPassword,
      },
    });
    if (error) await throwCloudFunctionError(error);
    if (!data?.ok) throw new Error("Password could not be changed. Please try again.");
  },
  async deleteAccount(confirmation: "DELETE", currentPassword?: string, googleReauthCode?: string) {
    if (USE_API) {
      await apiClient.auth.deleteAccount({
        confirmation,
        ...(currentPassword ? { current_password: currentPassword } : {}),
        ...(googleReauthCode ? { google_reauth_code: googleReauthCode } : {}),
      });
      return;
    }
    const { data, error } = await supabase.functions.invoke("account-security", {
      body: { action: "delete_account", confirmation, current_password: currentPassword },
    });
    if (error) await throwCloudFunctionError(error);
    if (!data?.ok) throw new Error("Account deletion could not be completed. Please try again.");
  },
  async beginGoogleReauth(userId: string) {
    if (USE_API) {
      return apiClient.auth.beginGoogleReauth();
    }
    sessionStorage.setItem("careeros.account-delete-reauth-user", userId);
    const result = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: `${window.location.origin}/profile?googleReauth=1`,
      extraParams: { prompt: "login select_account", max_age: "0" },
    });
    if (result.error) throw new Error(result.error.message ?? "Google reauthentication failed");
    return null;
  },
  async clearAfterAccountDeletion() {
    if (USE_API) {
      tokens.clear();
      apiUserCache = null;
      emit();
      return;
    }
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  },
  async google() {
    if (!USE_API) {
      const r = await lovable.auth.signInWithOAuth("google", {
        redirect_uri: window.location.origin + "/auth",
      });
      if (r.error) throw new Error(r.error.message ?? "Google sign-in failed");
      return;
    }
    window.location.href = `${API_BASE}/auth/google/login`;
  },
  /** FastAPI Google flow: the backend redirects to /auth?code=… with a one-time code. */
  async completeGoogle(code: string) {
    const r = await request<{ access_token: string; refresh_token: string }>(
      "/auth/google/exchange",
      { method: "POST", body: { code }, auth: false },
    );
    tokens.set(r.access_token, r.refresh_token);
    localSignOutInProgress = false;
    apiUserCache = null;
    emit();
  },
  async signOut(revoke = true) {
    if (!USE_API) {
      localSignOutInProgress = true;
      const revocation = revoke
        ? supabase.auth.signOut().then(({ error }) => {
            if (error) throw error;
          })
        : Promise.resolve();
      const revocationResult = revocation.then(() => null, (error: unknown) => error);
      await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
      const revocationError = await revocationResult;
      if (revocationError) throw revocationError;
      return;
    }
    // Use the captured token directly so a delayed revocation response cannot
    // refresh, retry, or clear a newer session created by an immediate login.
    const accessToken = tokens.access;
    const revocation = revoke && accessToken
      ? fetch(`${API_BASE}/auth/logout`, {
          method: "POST",
          headers: { Authorization: `Bearer ${accessToken}` },
        }).then((response) => {
          if (!response.ok) throw new ApiError(response.status, "Server sign-out could not be confirmed.");
        }).catch((error: unknown) => {
          if (error instanceof ApiError) throw error;
          throw new ApiError(0, "Can't reach CareerOS right now. Check your connection.");
        })
      : Promise.resolve();
    tokens.clear();
    apiUserCache = null;
    emit();
    await revocation;
  },
  /** Fires on sign-in / sign-out / profile changes only. */
  onChange(cb: (signedIn: boolean) => void) {
    if (!USE_API) {
      const { data } = supabase.auth.onAuthStateChange((event, s) => {
        if (event === "SIGNED_IN") localSignOutInProgress = false;
        if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") cb(!!s);
      });
      return () => data.subscription.unsubscribe();
    }
    const l = () => cb(!!(tokens.access || tokens.refresh));
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
  invalidate() {
    apiUserCache = null;
  },
  // Keep subsequent route guards and profile reads in sync without another /auth/me.
  syncProfile(
    id: string,
    patch: Partial<Pick<AppUser, "full_name" | "target_role" | "onboarded">>,
  ) {
    if (apiUserCache) {
      apiUserCache = apiUserCache.then((user) => (user?.id === id ? { ...user, ...patch } : user));
    }
  },
};

export async function getUserId() {
  const u = await auth.getUser();
  if (!u) throw new Error("Not signed in");
  return u.id;
}

// ------------------------------------------------------------------ data

type Result<T = any> = {
  data: T;
  error: { message: string; status?: number; code?: string } | null;
};
type Op = "select" | "insert" | "update" | "upsert" | "delete";

/**
 * Small query builder covering the operations the data modules use
 * (select/insert/update/upsert/delete + eq/order/limit/single/maybeSingle).
 * In FastAPI mode it maps to owner-scoped REST endpoints under /data/{resource};
 * the server always decides the owner from the session, never from the request.
 */
class ApiQuery implements PromiseLike<Result> {
  private op: Op = "select";
  private body: unknown;
  private filters: [string, string][] = [];
  private orderBy?: string;
  private max?: number;
  private one: "single" | "maybe" | null = null;
  private conflict: string | undefined;
  constructor(private table: string) {}
  select(_cols?: string) {
    return this;
  }
  insert(v: unknown) {
    this.op = "insert";
    this.body = v;
    return this;
  }
  update(v: unknown) {
    this.op = "update";
    this.body = v;
    return this;
  }
  upsert(v: unknown, o?: { onConflict?: string }) {
    this.op = "upsert";
    this.body = v;
    this.conflict = o?.onConflict;
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  eq(col: string, val: unknown) {
    this.filters.push([col, String(val)]);
    return this;
  }
  order(col: string, o?: { ascending?: boolean }) {
    this.orderBy = `${col}.${o?.ascending === false ? "desc" : "asc"}`;
    return this;
  }
  limit(n: number) {
    this.max = n;
    return this;
  }
  single() {
    this.one = "single";
    return this;
  }
  maybeSingle() {
    this.one = "maybe";
    return this;
  }

  private async run(): Promise<Result> {
    const query: Record<string, string | number | undefined> = {
      order: this.orderBy,
      limit: this.max,
    };
    for (const [c, v] of this.filters) query[`eq.${c}`] = v;
    const rows = (v: unknown) => (Array.isArray(v) ? v : [v]);
    const path = `/data/${this.table}`;
    try {
      let data: any[] = [];
      if (this.op === "select") data = await request<any[]>(path, { query });
      else if (this.op === "insert")
        data = await request<any[]>(path, {
          method: "POST",
          body: { rows: rows(this.body) },
          maintenanceAction: "save",
        });
      else if (this.op === "upsert")
        data = await request<any[]>(path, {
          method: "PUT",
          body: { rows: rows(this.body), on_conflict: this.conflict },
          maintenanceAction: "save",
        });
      else if (this.op === "update")
        data = await request<any[]>(path, {
          method: "PATCH",
          body: this.body,
          query,
          maintenanceAction: "save",
        });
      else {
        await request(path, { method: "DELETE", query, maintenanceAction: "save" });
        data = [];
      }
      if (this.one === "single")
        return data[0]
          ? { data: data[0], error: null }
          : { data: null, error: { message: "Not found" } };
      if (this.one === "maybe") return { data: data[0] ?? null, error: null };
      return { data, error: null };
    } catch (e) {
      const err = e as ApiError;
      return {
        data: null,
        error: {
          message: err.message,
          status: err.status,
          code: err.code ?? (err.status === 409 ? "23505" : String(err.status ?? "")),
        },
      };
    }
  }
  then<A = Result, B = never>(
    ok?: ((v: Result) => A | PromiseLike<A>) | null,
    bad?: ((r: unknown) => B | PromiseLike<B>) | null,
  ) {
    return this.run().then(ok, bad);
  }
}

export const db = {
  from(table: string): any {
    return USE_API
      ? new ApiQuery(table)
      : (supabase as unknown as { from: (t: string) => unknown }).from(table);
  },
};

// ------------------------------------------------------------------ AI (FastAPI mode only; preview uses server functions)

export type NotificationRecord = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
};

export type ResumeAnalysisReport = {
  ok: true;
  score: number;
  checks: { criterion: string; passed: boolean; points: number; detail: string }[];
  suggestions: { section: string; original: string; suggested: string; reason: string }[];
  readability_feedback: string[];
  covered_keywords: string[];
  missing_keywords: string[];
  job_description_provided: boolean;
  note: string;
  analysis_id: string;
  created_at: string;
  credit_consumed: boolean;
};

export type SubscriptionStatus = {
  plan: "FREE" | "PREMIUM";
  subscription_status: string;
  total_free_credits: number;
  used_free_credits: number;
  reserved_free_credits: number;
  remaining_free_credits: number;
  analysis_allowed: boolean;
  upgrade_required: boolean;
  current_period_end: string | null;
};

export type SubscriptionPlan = {
  id: "FREE" | "PREMIUM";
  name: string;
  price_paise: number;
  currency: string;
  billing_interval: "month" | null;
  analysis_limit: number | null;
  features: string[];
};

export type PaymentRecord = {
  id: string;
  plan: string;
  amount_paise: number;
  currency: string;
  provider: string;
  provider_order_id: string | null;
  provider_payment_id: string | null;
  status: "PENDING" | "SUCCEEDED" | "FAILED" | string;
  failure_reason?: string | null;
  created_at: string;
  updated_at: string;
};

// Only the configured FastAPI server supplies notification records.
export const notifications = {
  list: () =>
    request<NotificationRecord[]>("/notifications/refresh", {
      method: "POST",
      body: { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
    }),
  unreadCount: () =>
    request<{ count: number }>("/notifications/refresh-unread-count", {
      method: "POST",
      body: { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
    }),
  read: (id: string) =>
    request<NotificationRecord>(`/notifications/${encodeURIComponent(id)}/read`, { method: "PUT" }),
  readAll: () => request<void>("/notifications/read-all", { method: "PUT" }),
};

export const ai = {
  assistantStatus: () => request<AssistantStatus>("/ai/assistant/status"),
  assistantChat: (messages: AssistantMessage[]) =>
    request<AssistantReply>("/ai/assistant", { method: "POST", body: { messages } }),
  interviewFeedback: (d: object) =>
    request<{ ok: true; data: Record<string, string | string[]> } | { ok: false; error: string }>(
      "/ai/interview/feedback",
      { method: "POST", body: d },
    ),
  interviewModelAnswer: (d: object) =>
    request<{ ok: true; data: Record<string, string | string[]> } | { ok: false; error: string }>(
      "/ai/interview/model-answer",
      { method: "POST", body: d },
    ),
  improveWording: (d: object) =>
    request<{ ok: true; text: string } | { ok: false; error: string }>("/ai/resume/improve", {
      method: "POST",
      body: d,
    }),
  analyzeResume: (d: object) =>
    request<ResumeAnalysisReport | { ok: false; error: string }>("/ai/resume/analyze", {
      method: "POST",
      body: d,
    }),
  latestResumeAnalysis: (resumeId: string) =>
    request<{ analysis: ResumeAnalysisReport | null }>(
      `/ai/resume/${encodeURIComponent(resumeId)}/analysis/latest`,
    ),
  resumeAnalysis: (analysisId: string) =>
    request<ResumeAnalysisReport>(`/ai/resume/analysis/${encodeURIComponent(analysisId)}`),
};

export const subscription = {
  status: () => request<SubscriptionStatus>("/subscription/status"),
  usage: () =>
    request<
      SubscriptionStatus & {
        analyses: {
          id: string;
          resume_id: string;
          status: string;
          credit_consumed: boolean;
          created_at: string;
        }[];
      }
    >("/subscription/usage"),
  plans: () =>
    request<{ plans: SubscriptionPlan[]; checkout_available: boolean }>("/subscription/plans", {
      auth: false,
    }),
  payments: () => request<{ payments: PaymentRecord[] }>("/subscription/payments"),
  payment: (id: string) =>
    request<PaymentRecord>(`/subscription/payments/${encodeURIComponent(id)}`),
  createOrder: (idempotencyKey: string) =>
    request<PaymentRecord & { key_id: string }>("/subscription/payments/order", {
      method: "POST",
      body: { idempotency_key: idempotencyKey },
    }),
  verifyPayment: (d: {
    transaction_id: string;
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  }) => request<PaymentRecord>("/subscription/payments/verify", { method: "POST", body: d }),
  paymentFailed: (transactionId: string, reason: "failed" | "cancelled" = "failed") =>
    request<PaymentRecord>("/subscription/payments/failure", {
      method: "POST",
      body: { transaction_id: transactionId, reason },
    }),
  cancel: () => request<SubscriptionStatus>("/subscription/cancel", { method: "POST" }),
};

// ------------------------------------------------------------------ Opportunities (FastAPI mode only)

export type LiveJob = {
  id: string;
  slug: string;
  title: string;
  company_id: string;
  company: string;
  location: string;
  work_mode: string;
  level: string;
  salary: string | null;
  description: string;
  requirements: string[];
  skills: { name: string; required_level: number; importance: string; category?: string | null }[];
  posted_at: string;
  posted_at_known: boolean;
  updated_at: string | null;
  content_version?: string | null;
  first_seen_at: string | null;
  employment_type: string | null;
  department: string | null;
  is_new: boolean;
  source: { key: string; name: string; kind: string; is_demo: boolean };
  official_url: string;
  apply_url: string;
  status: string;
  saved: boolean;
};
export type LiveJobPage = {
  items: LiveJob[];
  total: number;
  page: number;
  page_size: number;
  meta: {
    last_successful_sync: string | null;
    configured_sources: number;
    healthy_sources: number;
    new_jobs: number;
    new_window_hours: number;
    includes_demo: boolean;
  } | null;
};
export type LiveJobSummary = {
  id: string;
  slug: string;
  title: string;
  company_id: string;
  company: string;
  company_logo_url: string | null;
  location: string;
  work_mode: string;
  level: string;
  salary: string | null;
  posted_at: string;
  posted_at_known: boolean;
  updated_at: string | null;
  first_seen_at: string | null;
  employment_type: string | null;
  department: string | null;
  is_new: boolean;
  apply_url: string;
  source: { name: string };
  saved: boolean;
};
export type LiveJobSummaryPage = Omit<LiveJobPage, "items"> & { items: LiveJobSummary[] };
export type JobFilters = {
  [K in "q" | "mode" | "location" | "company_id" | "employment_type" | "skill" | "sort"]?:
    string | undefined;
} & { page?: number; page_size?: number; posted_within?: "24h" | "3d" | "7d" | "30d" | undefined };

export type JobSourceRecord = {
  id: string;
  key: string;
  name: string;
  kind: string;
  is_demo: boolean;
  enabled: boolean;
  status: string;
  last_success_at: string | null;
  last_checked_at: string | null;
  last_error: string | null;
  provider: string | null;
  board_token: string | null;
  region: string;
  company_id: string | null;
  company_name: string | null;
  careers_url: string | null;
  validated_at: string | null;
  monitored: boolean;
  syncing: boolean;
  job_count: number;
  last_fetched_count: number;
  last_new_count: number;
  last_updated_count: number;
  last_expired_count: number;
};
export type SyncResult = {
  ok: boolean;
  fetched: number;
  new: number;
  updated: number;
  unchanged: number;
  expired: number;
  notifications: number;
  error_kind: string | null;
  error: string | null;
};

export const jobs = {
  list: (f: JobFilters) => request<LiveJobSummaryPage>("/opportunities", { query: f }),
  catalog: (f: JobFilters) => request<LiveJobPage>("/jobs", { query: f }),
  get: (id: string) => request<LiveJob>(`/jobs/${encodeURIComponent(id)}`),
};

export type CompanyRecord = {
  id: string;
  slug: string;
  name: string;
  industry: string | null;
  headquarters: string | null;
  size: string | null;
  description: string | null;
  website_url: string | null;
  careers_url: string | null;
  logo_url: string | null;
  active_jobs: number;
  followed: boolean;
};
export type AdminCompaniesPage = {
  items: CompanyRecord[];
  total: number;
  limit: 10;
  offset: number;
};
export type CompanyDirectoryPage = {
  items: CompanyRecord[];
  total: number;
  page: number;
  page_size: 12;
  industries: string[];
  locations: string[];
};
export type InsightDistribution = {
  items: { name: string; count: number }[];
  known: number;
  total: number;
};
export type CompanyIntelligence = {
  company: CompanyRecord;
  open_positions: number;
  recently_posted: number;
  hiring_locations: number;
  hiring_departments: number;
  last_successful_sync: string | null;
  job_sources: string[];
  departments: InsightDistribution;
  locations: InsightDistribution;
  work_arrangements: InsightDistribution;
  employment_types: InsightDistribution;
  posting_activity: { date: string; count: number }[];
  verified_posting_coverage: number;
};
export type SkillDemandItem = {
  skill_id: string;
  skill: string;
  category: string;
  jobs_requesting: number;
  demand_percent: number;
};
export type CompanySkillDemand = {
  eligible_jobs: number;
  analyzed_jobs: number;
  insufficient_jobs: number;
  awaiting_jobs: number;
  failed_jobs: number;
  extraction_coverage_percent: number;
  unique_skills: number;
  items: SkillDemandItem[];
  total: number;
  page: number;
  page_size: number;
  categories: string[];
  departments: string[];
  top_skills: SkillDemandItem[];
};
export type CompatibilitySkill = {
  skill: string;
  category: string;
  candidate_level: number | null;
  candidate_level_label: string;
  requirement_level: number | null;
  importance: "REQUIRED" | "PREFERRED" | "UNSPECIFIED";
  target_status: "ON_TARGET" | "BELOW_TARGET" | "UNSPECIFIED" | "NOT_ASSESSED" | "MISSING";
  jobs_requesting: number;
  required_jobs: number;
  preferred_jobs: number;
  role_template_importance: "REQUIRED" | "PREFERRED" | null;
  explanation: string;
};
export type CompatibilityOpportunity = {
  job_id: string;
  title: string;
  location: string | null;
  work_arrangement: string | null;
  experience_level: string | null;
  matched_skills: CompatibilitySkill[];
  missing_skills: CompatibilitySkill[];
  not_assessed_skills: CompatibilitySkill[];
  requirement_count: number;
  assessed_count: number;
  assessment_coverage_percent: number;
  ranking_confidence: "SUFFICIENT" | "LIMITED";
  role_match_basis: "TITLE" | "DEPARTMENT_AND_SKILLS";
  match_explanation: string;
  experience_caveat: string;
};
export type CompanyCompatibility = {
  status: "READY" | "NO_TARGET_ROLE" | "UNSUPPORTED_ROLE" | "NO_RELEVANT_OPPORTUNITIES";
  target_role: string | null;
  relevant_opportunities: number;
  matched_skills: CompatibilitySkill[];
  missing_skills: CompatibilitySkill[];
  not_assessed_skills: CompatibilitySkill[];
  skill_count: number;
  assessed_skill_count: number;
  assessment_coverage_percent: number;
  limited_data_opportunities: number;
  opportunities: CompatibilityOpportunity[];
  total: number;
  page: number;
  page_size: number;
  priority_missing_skills: CompatibilitySkill[];
  priority_not_assessed_skills: CompatibilitySkill[];
  ranking_method: string;
};
export const companyDirectory = {
  list: () => request<CompanyRecord[]>("/companies"),
  page: (filters: {
    q?: string;
    industry?: string;
    location?: string;
    hiring_now?: boolean;
    following?: boolean;
    page: number;
  }) => request<CompanyDirectoryPage>("/companies/page", { query: filters }),
  intelligence: (id: string) =>
    request<CompanyIntelligence>(`/companies/${encodeURIComponent(id)}/intelligence`),
  skillDemand: (
    id: string,
    filters: {
      q?: string;
      category?: string;
      department?: string;
      page?: number;
      page_size?: number;
    },
  ) =>
    request<CompanySkillDemand>(`/companies/${encodeURIComponent(id)}/skill-demand`, {
      query: filters,
    }),
  compatibility: (id: string, page = 1, page_size = 5) =>
    request<CompanyCompatibility>(`/companies/${encodeURIComponent(id)}/compatibility`, {
      query: { page, page_size },
    }),
  jobs: (
    id: string,
    page = 1,
    page_size = 25,
    filters: { q?: string; skill?: string; department?: string } = {},
  ) =>
    request<LiveJobPage>(`/companies/${encodeURIComponent(id)}/jobs`, {
      query: { page, page_size, ...filters },
    }),
  follow: (id: string) =>
    request<void>(`/companies/${encodeURIComponent(id)}/follow`, { method: "POST" }),
  unfollow: (id: string) =>
    request<void>(`/companies/${encodeURIComponent(id)}/follow`, { method: "DELETE" }),
};

export type AdminDashboard = {
  users: number;
  companies: number;
  jobs: number;
  applications: number;
  sources: number;
  sources_in_error: number;
};
export type AdminUserRecord = {
  id: string;
  email: string;
  role: string;
  is_active: boolean;
  created_at: string;
  name: string | null;
  target_role: string | null;
};
export type AdminJobRecord = {
  id: string;
  title: string;
  company: string;
  status: string;
  source: string;
  posted_at: string;
  location: string;
  official_url: string;
  apply_url: string;
};
export type AdminJobsResponse = {
  items: AdminJobRecord[];
  total: number;
  limit: number;
  offset: number;
};
export type AdminRoleSkill = {
  skill: string;
  level: number;
  importance: "REQUIRED" | "PREFERRED";
  category: string;
  in_catalog: boolean;
};
export type AdminRole = { name: string; requirements: AdminRoleSkill[] };
export type AdminRoleCatalog = {
  roles: AdminRole[];
  total_roles: number;
  unique_skills: number;
  required_mappings: number;
  preferred_mappings: number;
  missing_catalog_skills: string[];
};
export type AdminPaymentMode = "LIVE" | "TEST" | "UNCLASSIFIED";
export type AdminPaymentTotals = {
  paid_paise: number;
  successful_count: number;
  failed_pending_count: number;
  refunds_paise: number;
  net_revenue_paise: number;
};
export type AdminPaymentRecord = {
  id: string;
  user_id: string;
  customer_name: string | null;
  customer_email: string;
  amount_paise: number;
  currency: string;
  status: "PENDING" | "SUCCEEDED" | "FAILED";
  mode: AdminPaymentMode;
  created_at: string;
  captured_at: string | null;
  payment_date: string;
  razorpay_order_id: string | null;
  razorpay_payment_id: string | null;
  premium_access: {
    active: boolean;
    plan: string;
    status: string;
    expires_at: string | null;
  } | null;
  refunds: {
    id: string;
    amount_paise: number;
    currency: string;
    status: string;
    refunded_at: string | null;
  }[];
  refunded_amount_paise: number;
};
export type AdminPaymentsResponse = {
  payments: AdminPaymentRecord[];
  total: number;
  limit: number;
  offset: number;
  summary: Record<AdminPaymentMode, AdminPaymentTotals>;
  range: { start: string | null; end: string | null };
};
export const admin = {
  dashboard: () => request<AdminDashboard>("/admin/dashboard"),
  users: () => request<AdminUserRecord[]>("/admin/users", { query: { limit: 100 } }),
  setUserActive: (id: string, active: boolean) =>
    request<Pick<AdminUserRecord, "id" | "is_active">>(
      `/admin/users/${encodeURIComponent(id)}/active`,
      { method: "PUT", query: { active } },
    ),
  companies: () => request<CompanyRecord[]>("/admin/companies"),
  companyPage: (query: { offset: number; q?: string }) =>
    request<AdminCompaniesPage>("/admin/companies/page", { query }),
  roleCatalog: () => request<AdminRoleCatalog>("/admin/roles"),
  jobs: (query: { limit: 25 | 50 | 100; offset: number; q?: string; status?: string }) =>
    request<AdminJobsResponse>("/admin/jobs", { query }),
  payments: (query: {
    start?: string;
    end?: string;
    status?: string;
    mode?: AdminPaymentMode;
    limit?: number;
    offset?: number;
  }) => request<AdminPaymentsResponse>("/admin/payments", { query }),
  updateJob: (id: string, body: { status?: string; title?: string }) =>
    request<Pick<AdminJobRecord, "id" | "status" | "title">>(
      `/admin/jobs/${encodeURIComponent(id)}`,
      { method: "PUT", body },
    ),
};

export const jobSources = {
  list: () => request<JobSourceRecord[]>("/admin/job-sources"),
  create: (b: {
    provider: string;
    board_token: string;
    region?: string;
    company_name?: string;
    careers_url?: string | undefined;
  }) => request<JobSourceRecord>("/admin/job-sources", { method: "POST", body: b }),
  update: (id: string, b: { enabled?: boolean; board_token?: string; careers_url?: string }) =>
    request<JobSourceRecord>(`/admin/job-sources/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: b,
    }),
  test: (id: string) =>
    request<SyncResult>(`/admin/job-sources/${encodeURIComponent(id)}/test`, { method: "POST" }),
  sync: (id: string) =>
    request<SyncResult>(`/admin/job-sources/${encodeURIComponent(id)}/sync`, { method: "POST" }),
  remove: (id: string) =>
    request<{ deleted: boolean; jobs_removed: number }>(
      `/admin/job-sources/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    ),
};

export type MaintenanceSettings = {
  enabled: boolean;
  message: string | null;
  estimated_return_at: string | null;
  support_email: string | null;
};

export const platformMaintenance = {
  status: () => request<MaintenanceSettings>("/system/maintenance", { auth: false }),
  get: () => request<MaintenanceSettings>("/admin/settings/maintenance"),
  update: (settings: MaintenanceSettings) =>
    request<MaintenanceSettings>("/admin/settings/maintenance", { method: "PUT", body: settings }),
};

// ------------------------------------------------------------------ Admin platform analytics (FastAPI only)

export type AnalyticsRange = {
  start: string;
  end: string;
  days: number;
  bucket: "daily" | "weekly" | "monthly";
};
export type AnalyticsQuery = { days?: number; start?: string; end?: string };
export type SeriesPoint = { period: string; count: number };

export type AdminOverview = {
  range: AnalyticsRange;
  users: { total: number; new: number; growth_pct: number | null };
  jobs: { active: number; new: number };
  companies: { total: number; with_sources: number; new: number };
  active_users: { daily: number; monthly: number };
  applications: { total: number; new: number };
  engagement: { events: number };
};
export type AdminUsersAnalytics = {
  range: AnalyticsRange;
  registrations: SeriesPoint[];
  cumulative: SeriesPoint[];
  activity: SeriesPoint[];
};
export type AdminJobsAnalytics = {
  range: AnalyticsRange;
  new_per_period: SeriesPoint[];
  by_company: { name: string; jobs: number }[];
  by_role: { name: string; jobs: number }[];
  by_location: { name: string; jobs: number }[];
  sources: {
    id: string;
    name: string;
    provider: string | null;
    status: string;
    enabled: boolean;
    is_demo: boolean;
    jobs: number;
    last_fetched: number;
    last_new: number;
    last_updated: number;
    last_expired: number;
    last_success_at: string | null;
    last_error: string | null;
  }[];
};
export type AdminEngagement = {
  range: AnalyticsRange;
  most_followed: { name: string; followers: number }[];
  searched_roles: { term: string; count: number }[];
  feature_usage: { kind: string; events: number; users: number }[];
  activity: {
    daily_active: number;
    weekly_active: number;
    monthly_active: number;
    new_registrations: number;
    returning_users: number;
    active_in_range: number;
  };
};
export type AdminNotificationsAnalytics = {
  range: AnalyticsRange;
  total: number;
  read: number;
  by_type: { type: string; count: number }[];
  series: SeriesPoint[];
  email: { configured: boolean; note: string };
};
export type AdminInsights = {
  range: { start: string; end: string; days: number };
  insights: { kind: string; text: string }[];
};

const aq = (q: AnalyticsQuery) =>
  q.start && q.end ? { start: q.start, end: q.end } : { days: q.days ?? 30 };

export const adminAnalytics = {
  overview: (q: AnalyticsQuery) =>
    request<AdminOverview>("/admin/analytics/overview", { query: aq(q) }),
  users: (q: AnalyticsQuery) =>
    request<AdminUsersAnalytics>("/admin/analytics/users", { query: aq(q) }),
  jobs: (q: AnalyticsQuery) =>
    request<AdminJobsAnalytics>("/admin/analytics/jobs", { query: aq(q) }),
  engagement: (q: AnalyticsQuery) =>
    request<AdminEngagement>("/admin/analytics/engagement", { query: aq(q) }),
  notifications: (q: AnalyticsQuery) =>
    request<AdminNotificationsAnalytics>("/admin/analytics/notifications", { query: aq(q) }),
  insights: (q: AnalyticsQuery) =>
    request<AdminInsights>("/admin/analytics/insights", { query: aq(q) }),
};

// ------------------------------------------------------------------ Calendar (FastAPI /calendar/events, or the built-in table)

export type CalendarEventRecord = {
  id: string;
  type: string;
  title: string;
  notes: string | null;
  location: string | null;
  all_day: boolean;
  starts_at: string;
  ends_at: string | null;
  application_id: string | null;
  activity_kind?: "INTERVIEW" | "FOLLOW_UP" | null;
  activity_status?: "scheduled" | "completed" | "cancelled";
  interview_mode?: "virtual" | "in_person" | "phone" | null;
  meeting_url?: string | null;
  follow_up_purpose?:
    | "application_status_inquiry"
    | "interview_follow_up"
    | "recruiter_communication"
    | "offer_follow_up"
    | "other"
    | null;
  idempotency_key?: string | null;
};
export type CalendarEventInput = Omit<
  CalendarEventRecord,
  | "id"
  | "activity_kind"
  | "activity_status"
  | "interview_mode"
  | "meeting_url"
  | "follow_up_purpose"
  | "idempotency_key"
> &
  Partial<
    Pick<
      CalendarEventRecord,
      | "activity_kind"
      | "activity_status"
      | "interview_mode"
      | "meeting_url"
      | "follow_up_purpose"
      | "idempotency_key"
    >
  >;

const calTable = () =>
  (supabase as unknown as { from: (t: string) => any }).from("calendar_events");
const cloud = async <T>(
  p: PromiseLike<{ data: T; error: { message: string } | null }>,
): Promise<T> => {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data;
};
const CAL_COLS =
  "id,type,title,notes,location,all_day,starts_at,ends_at,application_id,activity_kind,activity_status,interview_mode,meeting_url,follow_up_purpose,idempotency_key";

export const calendarEvents = {
  get: (id: string): Promise<CalendarEventRecord> =>
    USE_API
      ? request<CalendarEventRecord>(`/calendar/events/${encodeURIComponent(id)}`)
      : cloud(calTable().select(CAL_COLS).eq("id", id).single()),
  activities: (applicationId?: string): Promise<CalendarEventRecord[]> =>
    USE_API
      ? Promise.all(
          ["INTERVIEW", "FOLLOW_UP"].map((activity_kind) =>
            request<CalendarEventRecord[]>("/calendar/events", {
              query: { application_id: applicationId, activity_kind },
            }),
          ),
        ).then((lists) => lists.flat())
      : cloud(
          (() => {
            let q = calTable()
              .select(CAL_COLS)
              .in("activity_kind", ["INTERVIEW", "FOLLOW_UP"])
              .order("starts_at");
            if (applicationId) q = q.eq("application_id", applicationId);
            return q;
          })(),
        ),
  list: (
    start: string,
    end: string,
    filters: { applicationId?: string; activityKind?: string } = {},
  ): Promise<CalendarEventRecord[]> =>
    USE_API
      ? request<CalendarEventRecord[]>("/calendar/events", {
          query: {
            start,
            end,
            application_id: filters.applicationId,
            activity_kind: filters.activityKind,
          },
        })
      : cloud(
          (() => {
            let q = calTable()
              .select(CAL_COLS)
              .gte("starts_at", start)
              .lte("starts_at", end)
              .order("starts_at");
            if (filters.applicationId) q = q.eq("application_id", filters.applicationId);
            if (filters.activityKind) q = q.eq("activity_kind", filters.activityKind);
            return q;
          })(),
        ),
  create: (b: CalendarEventInput): Promise<CalendarEventRecord> =>
    USE_API
      ? request<CalendarEventRecord>("/calendar/events", { method: "POST", body: b })
      : cloud(
          (b.idempotency_key
            ? calTable().upsert(b, { onConflict: "user_id,idempotency_key" })
            : calTable().insert(b)
          )
            .select(CAL_COLS)
            .single(),
        ),
  update: (id: string, b: Partial<CalendarEventInput>): Promise<CalendarEventRecord> =>
    USE_API
      ? request<CalendarEventRecord>(`/calendar/events/${encodeURIComponent(id)}`, {
          method: "PATCH",
          body: b,
        })
      : cloud(calTable().update(b).eq("id", id).select(CAL_COLS).single()),
  remove: async (id: string): Promise<void> => {
    if (USE_API)
      return request<void>(`/calendar/events/${encodeURIComponent(id)}`, { method: "DELETE" });
    await cloud(calTable().delete().eq("id", id));
  },
};
