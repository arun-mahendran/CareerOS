import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowRight, Check, Sparkles, Target } from "lucide-react";
import { toast } from "sonner";
import { useQuery } from "@tanstack/react-query";
import { Logo } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { profileQuery, useCompleteOnboarding } from "@/lib/user-data";
import { TARGET_ROLE_NAMES } from "@/lib/roadmap/catalog";
import { auth, USE_API } from "@/services/backend";

export const Route = createFileRoute("/onboarding")({
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  ssr: false,
  beforeLoad: async () => {
    const user = await auth.getUser();
    if (!user) throw redirect({ to: "/auth" });
    if (user.role === "admin") throw redirect({ to: "/admin" });
    if (!USE_API || user.onboarded) throw redirect({ to: "/dashboard" });
  },
  component: OnboardingPage,
});

function OnboardingPage() {
  const navigate = useNavigate();
  const { data: profile } = useQuery(profileQuery);
  const [role, setRole] = useState("");
  const complete = useCompleteOnboarding();

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!role || complete.isPending) return;
    try {
      await complete.mutateAsync(role);
      toast.success("Your career profile is ready.");
      await navigate({ to: "/dashboard", replace: true });
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "We couldn't save your target role. Please try again.",
      );
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-4 py-4 text-foreground sm:px-8 sm:py-5">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 sm:gap-5">
        <header>
          <Logo />
        </header>
        <section className="grid overflow-hidden rounded-3xl border bg-card shadow-soft md:grid-cols-[0.85fr_1.15fr]">
          <div className="relative flex flex-col justify-between gap-6 overflow-hidden bg-gradient-to-br from-indigo-700 via-blue-700 to-cyan-600 p-5 text-white sm:p-7 lg:p-8 [@media(max-height:800px)]:gap-4 [@media(max-height:800px)]:p-5">
            <div className="absolute -right-20 -top-20 size-64 rounded-full border-[36px] border-white/10" />
            <div className="relative">
              <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold">
                <Sparkles className="size-3.5" /> YOUR CAREER WORKSPACE
              </span>
              <h1 className="mt-6 text-3xl font-bold leading-tight sm:text-4xl [@media(max-height:800px)]:mt-4">
                Build a career plan that fits you.
              </h1>
              <p className="mt-3 max-w-sm text-sm leading-6 text-white/80">
                Choose a target role to personalize your skill insights, roadmap, learning resources
                and interview practice.
              </p>
            </div>
            <div className="relative flex items-center gap-3 rounded-2xl border border-white/20 bg-white/10 p-3 backdrop-blur">
              <span className="grid size-10 place-items-center rounded-xl bg-white/15">
                <Target className="size-5" />
              </span>
              <div>
                <p className="text-sm font-semibold">One clear next step</p>
                <p className="mt-0.5 text-xs text-white/75">You can change your role any time.</p>
              </div>
            </div>
          </div>

          <form
            onSubmit={submit}
            className="p-5 sm:p-7 lg:p-8 [@media(max-height:800px)]:p-5 [@media(max-height:760px)]:p-4"
          >
            <p className="text-sm font-semibold text-primary">LET’S GET STARTED</p>
            <h2 className="mt-1.5 text-2xl font-bold [@media(max-height:760px)]:mt-1">
              What role are you working toward?
            </h2>
            <p className="mt-1.5 text-sm text-muted-foreground [@media(max-height:760px)]:mt-1">
              {profile?.full_name ? `Welcome, ${profile.full_name}. ` : ""}Choose the role you want
              CareerOS to help you prepare for.
            </p>
            <fieldset
              className="mt-4 space-y-1.5 sm:mt-5 [@media(max-height:760px)]:mt-3 [@media(max-height:760px)]:space-y-1"
              disabled={complete.isPending}
            >
              <legend className="sr-only">Select your target career role</legend>
              {TARGET_ROLE_NAMES.map((name) => {
                const selected = role === name;
                return (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setRole(name)}
                    className={`flex min-h-11 w-full items-center justify-between rounded-xl border px-4 py-2.5 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${selected ? "border-primary bg-primary/5 text-primary" : "border-border hover:border-primary/40 hover:bg-muted/50"}`}
                  >
                    {name}
                    {selected && <Check aria-hidden="true" className="size-4" />}
                  </button>
                );
              })}
            </fieldset>
            {complete.isError && (
              <p role="alert" className="mt-4 text-sm text-destructive">
                Your selection wasn’t saved. Please try again.
              </p>
            )}
            <Button
              type="submit"
              disabled={!role || complete.isPending}
              className="mt-5 h-11 w-full gap-2 [@media(max-height:760px)]:mt-3"
            >
              {complete.isPending ? "Saving your role…" : "Continue to CareerOS"}
              {!complete.isPending && <ArrowRight className="size-4" />}
            </Button>
            <p className="mt-2.5 text-center text-xs text-muted-foreground [@media(max-height:760px)]:mt-1.5">
              Your choice is saved to your CareerOS profile.
            </p>
          </form>
        </section>
      </div>
    </main>
  );
}
