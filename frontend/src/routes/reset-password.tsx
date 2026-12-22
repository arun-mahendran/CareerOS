import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { auth } from "@/services/backend";
import { Logo } from "@/components/brand";
import { PasswordRequirements } from "@/components/password-requirements";
import { getPasswordRequirements, PASSWORD_MAX_LENGTH } from "@/lib/password-policy";
import { Eye, EyeOff } from "lucide-react";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Set a new password — CareerOS" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "description", content: "Choose a new password for your CareerOS account." },
      { property: "og:title", content: "Set a new password — CareerOS" },
      { property: "og:description", content: "Choose a new password for your CareerOS account." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }],
  }),
  component: Reset,
});

function Reset() {
  const navigate = useNavigate();
  const [pw, setPw] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const passwordPolicy = getPasswordRequirements(pw);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!passwordPolicy.valid || busy) return;
    setBusy(true);
    try {
      await auth.updatePassword(pw, new URLSearchParams(window.location.search).get("token"));
    } catch (error) {
      toast.error((error as Error).message);
      setBusy(false);
      return;
    }
    toast.success("Password updated");
    if (await auth.hasSession()) { navigate({ to: "/dashboard" }); return; }
    navigate({ to: "/auth" });
  }
  return (
    <div className="grid min-h-screen place-items-center px-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl border bg-card p-7 shadow-float">
        <Logo />
        <h1 className="mt-6 text-xl font-bold">Set a new password</h1>
        <label htmlFor="reset-password" className="sr-only">New password</label>
        <div className="relative mt-5">
          <input
            id="reset-password"
            type={showPassword ? "text" : "password"}
            minLength={8}
            maxLength={PASSWORD_MAX_LENGTH}
            required
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            placeholder="New password"
            autoComplete="new-password"
            className="w-full rounded-lg border bg-background px-3 py-2.5 pr-11 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
          />
          <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} title={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword((visible) => !visible)} className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-lg text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {showPassword ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}
          </button>
        </div>
        <PasswordRequirements password={pw} />
        <button disabled={busy || !passwordPolicy.valid} className="mt-3 w-full rounded-lg bg-primary py-2.5 text-sm font-medium text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50">{busy ? "Updating…" : "Update password"}</button>
      </form>
    </div>
  );
}
