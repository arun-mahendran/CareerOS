import { createFileRoute, useNavigate, useSearch, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { auth, USE_API, type AppUser } from "@/services/backend";
import { ApiError } from "@/services/api";
import { Logo } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { AuthJourney } from "@/components/auth-journey";
import { PasswordRequirements } from "@/components/password-requirements";
import { getPasswordRequirements, PASSWORD_MAX_LENGTH } from "@/lib/password-policy";
import { ArrowLeft, ArrowRight, Eye, EyeOff, LoaderCircle, LockKeyhole, Mail } from "lucide-react";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign in — CareerOS" },
      { name: "description", content: "Sign in or create your CareerOS workspace." },
      { property: "og:title", content: "Sign in — CareerOS" },
      { property: "og:description", content: "Sign in or create your CareerOS workspace." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex, follow" },
    ],
  }),
  component: AuthPage,
});

function isMaintenanceFailure(error: unknown): boolean {
  return error instanceof ApiError && error.status === 503 && error.code === "MAINTENANCE_MODE";
}

function AuthPage() {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as Record<string, unknown>;
  const code = typeof search["code"] === "string" ? search["code"] : undefined;
  const oauthError = typeof search["error"] === "string" ? search["error"] : undefined;
  const [mode, setMode] = useState<"in" | "up" | "forgot">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busyAction, setBusyAction] = useState<"email" | "google" | null>(code ? "google" : null);
  const [callbackPending, setCallbackPending] = useState(Boolean(code));
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const passwordPolicy = getPasswordRequirements(password);

  const navigateForUser = useCallback(async (user: AppUser | null) => {
    if (!user) throw new Error("Your sign-in session could not be verified. Please try again.");
    await navigate({
      to: user.role === "admin" ? "/admin" : USE_API && !user.onboarded ? "/onboarding" : "/dashboard",
      replace: true,
    });
  }, [navigate]);

  useEffect(() => {
    let active = true;
    const clearCallbackFromAddress = () => window.history.replaceState(null, "", "/auth");

    if (oauthError) {
      clearCallbackFromAddress();
      toast.error("Google sign-in didn't complete. Please try again.");
      setBusyAction(null);
      setCallbackPending(false);
    } else if (code) {
      clearCallbackFromAddress();
      setBusyAction("google");
      void (USE_API ? auth.completeGoogle(code) : Promise.resolve())
        .then(() => auth.getUser())
        .then(navigateForUser)
        .catch((callbackError: unknown) => {
          if (!active) return;
          if (!isMaintenanceFailure(callbackError)) {
            toast.error(callbackError instanceof Error ? callbackError.message : "Google sign-in expired. Please try again.");
          }
          setBusyAction(null);
          setCallbackPending(false);
        });
    } else if (!code) {
      void auth.getUser().then(async (user) => {
        if (active && user) await navigateForUser(user);
      }).catch(() => {
        // Keep the sign-in form available when there is no valid existing session.
      });
    }

    return () => { active = false; };
  }, [code, oauthError, navigateForUser]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busyAction || (mode === "up" && !passwordPolicy.valid)) return;
    setBusyAction("email");
    try {
      if (mode === "in") {
        await auth.signIn(email, password);
        await navigateForUser(await auth.getUser());
      } else if (mode === "up") {
        const confirm = await auth.signUp(name, email, password);
        if (confirm) toast.success("Check your email to confirm your account.");
      } else {
        await auth.requestPasswordReset(email);
        toast.success("If an account exists for that email, a reset link is on its way.");
      }
    } catch (err) {
      if (!isMaintenanceFailure(err)) toast.error((err as Error).message);
    } finally {
      setBusyAction(null);
    }
  }

  async function google() {
    if (busyAction) return;
    setBusyAction("google");
    try {
      await auth.google();
    } catch (e) {
      if (!isMaintenanceFailure(e)) toast.error((e as Error).message);
      setBusyAction(null);
    }
  }

  const input = "auth-input";

  return (
    <div className={`auth-page ${mode === "up" ? "auth-registration" : ""}`}>
      <header className="auth-header">
        <Logo />
        <Button asChild variant="ghost" className="auth-home-link">
          <Link to="/">
            <ArrowLeft />
            Back to home
          </Link>
        </Button>
      </header>
      <main className="auth-layout">
        <AuthJourney />
        <section className={`auth-form-panel ${mode === "up" ? "auth-registration-card" : ""}`} aria-labelledby="auth-heading">
          <h2 id="auth-heading" className="text-[28px] font-bold leading-tight">
            {mode === "in" ? "Sign in to CareerOS" : mode === "up" ? "Create your workspace" : "Reset password"}
          </h2>
          <p className="mt-2 text-base text-muted-foreground">
            {mode === "forgot" ? "We'll email you a reset link." : mode === "up" ? "Your next chapter starts here." : "Pick up where you left off."}
          </p>

          {mode !== "forgot" && !callbackPending && (
            <>
              <Button onClick={google} disabled={busyAction !== null} aria-busy={busyAction === "google"} variant="outline" className="auth-google mt-6 h-12 w-full rounded-xl gap-3">
                {busyAction !== "google" && <svg viewBox="0 0 24 24" className="google-mark" aria-hidden="true"><path className="google-blue" d="M21.8 12.2c0-.7-.1-1.4-.2-2.1H12v4h5.5a4.7 4.7 0 0 1-2 3.1v2.6h3.3c1.9-1.8 3-4.4 3-7.6Z"/><path className="google-green" d="M12 22c2.7 0 5-.9 6.8-2.5l-3.3-2.6c-.9.6-2.1 1-3.5 1-2.6 0-4.8-1.8-5.6-4.1H3v2.7A10 10 0 0 0 12 22Z"/><path className="google-yellow" d="M6.4 13.8a6 6 0 0 1 0-3.6V7.5H3a10 10 0 0 0 0 9l3.4-2.7Z"/><path className="google-red" d="M12 6.1c1.5 0 2.8.5 3.8 1.5l2.9-2.8A9.6 9.6 0 0 0 12 2a10 10 0 0 0-9 5.5l3.4 2.7C7.2 7.9 9.4 6.1 12 6.1Z"/></svg>}
                {busyAction === "google" ? <><LoaderCircle className="animate-spin" aria-hidden="true" /><span role="status">Connecting to Google...</span></> : "Continue with Google"}
              </Button>
              <div className="my-5 flex items-center gap-4 text-sm text-muted-foreground">
                <span className="h-px flex-1 bg-border" />or continue with email<span className="h-px flex-1 bg-border" />
              </div>
            </>
          )}

          {callbackPending && busyAction === "google" ? (
            <div role="status" aria-live="polite" className="mt-6 flex min-h-12 items-center justify-center gap-2 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              Connecting to Google...
            </div>
          ) : <form onSubmit={submit} className="space-y-4 mt-4">
            {mode === "up" && <div><label htmlFor="auth-name" className="auth-label">Full name</label><input id="auth-name" className={input} autoComplete="name" placeholder="Your full name" value={name} onChange={(e) => setName(e.target.value)} required /></div>}
            <div><label htmlFor="auth-email" className="auth-label">Email address</label><div className="auth-input-wrap"><Mail /><input id="auth-email" className={input} type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required /></div></div>
            {mode !== "forgot" && (
              <div>
                <label htmlFor="auth-password" className="auth-label">Password</label>
                <div className="auth-input-wrap"><LockKeyhole /><input id="auth-password" className={input} type={showPassword ? "text" : "password"} autoComplete={mode === "up" ? "new-password" : "current-password"} placeholder="Enter your password" minLength={mode === "up" ? 8 : 6} maxLength={mode === "up" ? PASSWORD_MAX_LENGTH : undefined} value={password} onChange={(e) => setPassword(e.target.value)} required /><Button type="button" variant="ghost" size="icon" className="auth-password-toggle" aria-label={showPassword ? "Hide password" : "Show password"} title={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff /> : <Eye />}</Button></div>
                {mode === "up" && <PasswordRequirements password={password} />}
              </div>
            )}
            {mode === "in" && (
              <div className="auth-options">
                <label className="auth-remember">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                  />
                  <span>Remember me</span>
                </label>
                <Button
                  type="button"
                  variant="link"
                  className="h-auto p-0"
                  onClick={() => setMode("forgot")}
                >
                  Forgot password?
                </Button>
              </div>
            )}
            <Button disabled={busyAction !== null || (mode === "up" && !passwordPolicy.valid)} aria-busy={busyAction === "email"} className="auth-submit h-12 w-full rounded-xl text-base" type="submit">
              {busyAction === "email" ? <><LoaderCircle className="animate-spin" aria-hidden="true" /><span role="status">{mode === "in" ? "Signing in..." : "One moment…"}</span></> : <>{mode === "in" ? "Sign in" : mode === "up" ? "Create account" : "Send reset link"}<ArrowRight /></>}
            </Button>
          </form>}

          <div className="mt-7 border-t pt-5 text-center text-sm text-muted-foreground">
            {mode === "in" ? (
              <>
                 New to CareerOS? <Button onClick={() => setMode("up")} variant="link" className="h-auto p-0">Create an account</Button>
              </>
            ) : (
              <Button onClick={() => setMode("in")} variant="link" className="h-auto p-0">Back to sign in</Button>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
