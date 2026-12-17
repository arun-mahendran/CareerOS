import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Check,
  CircleCheck,
  CreditCard,
  Mail,
  Monitor,
  Moon,
  ShieldCheck,
  Sun,
  UserRound,
} from "lucide-react";
import { useTheme, type ThemePreference } from "@/components/theme-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/app-shell";
import { profileQuery } from "@/lib/user-data";
import { subscriptionStatusQuery } from "@/lib/subscription";
import { Progress } from "@/components/ui/progress";
import { USE_API } from "@/services/backend";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: [
      { title: "Settings — CareerOS" },
      { name: "description", content: "Appearance, notifications and connected accounts." },
      { property: "og:title", content: "Settings — CareerOS" },
      { property: "og:description", content: "Appearance, notifications and connected accounts." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Settings,
});

const themeOptions: {
  value: ThemePreference;
  label: string;
  Icon: typeof Sun;
}[] = [
  { value: "system", label: "System default", Icon: Monitor },
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
];

function ThemePreview({ preference }: { preference: ThemePreference }) {
  const pane = (dark: boolean) => (
    <div
      className={`min-w-0 flex-1 self-stretch rounded-md border p-1 ${dark ? "border-slate-700 bg-slate-950" : "border-slate-200 bg-white"}`}
    >
      <div className="flex h-1 items-center gap-1">
        <span className={`size-1 rounded-full ${dark ? "bg-slate-600" : "bg-slate-300"}`} />
        <span className={`h-0.5 w-5 rounded-full ${dark ? "bg-slate-700" : "bg-slate-200"}`} />
      </div>
      <div className="mt-1 flex min-h-0 gap-1">
        <span
          className={`h-4 w-2.5 shrink-0 rounded-sm ${dark ? "bg-slate-800" : "bg-slate-100"}`}
        />
        <span className="block min-w-0 flex-1 space-y-0.5 pt-0.5">
          <span
            className={`block h-0.5 w-3/4 rounded-full ${dark ? "bg-slate-600" : "bg-slate-300"}`}
          />
          <span
            className={`block h-0.5 w-full rounded-full ${dark ? "bg-slate-800" : "bg-slate-100"}`}
          />
          <span className="block h-0.5 w-1/2 rounded-full bg-primary/70" />
        </span>
      </div>
    </div>
  );

  return (
    <div
      aria-hidden="true"
      className="hidden h-[46px] gap-1 overflow-hidden rounded-lg bg-muted p-1 sm:flex"
    >
      {preference === "system" ? (
        <>
          {pane(false)}
          {pane(true)}
        </>
      ) : (
        pane(preference === "dark")
      )}
    </div>
  );
}

function Settings() {
  const { data: profile } = useQuery(profileQuery);
  const billingQuery = useQuery({ ...subscriptionStatusQuery, enabled: USE_API });
  const { preference, setTheme } = useTheme();
  const billing = billingQuery.data;
  const plan = billing?.plan;
  const rawStatus = billing?.subscription_status;
  const statusLabel = rawStatus
    ? rawStatus
        .toLowerCase()
        .split(/[_\s-]+/)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(" ")
    : "Unavailable";
  const statusClass =
    rawStatus === "ACTIVE"
      ? "border-success/30 bg-success/10 text-success"
      : ["EXPIRED", "PAST_DUE", "FAILED"].includes(rawStatus ?? "")
        ? "border-destructive/30 bg-destructive/10 text-destructive"
        : "border-border bg-muted text-muted-foreground";

  const connectedProviders = new Set(profile?.authentication_providers ?? []);
  const accounts = [
    ...(profile?.password_enabled || connectedProviders.has("email")
      ? [{ id: "email", label: "Email and password", Icon: Mail }]
      : []),
    ...(connectedProviders.has("google") ? [{ id: "google", label: "Google", Icon: null }] : []),
    ...Array.from(connectedProviders)
      .filter((provider) => !["email", "password", "google"].includes(provider))
      .map((provider) => ({
        id: provider,
        label: provider.charAt(0).toUpperCase() + provider.slice(1),
        Icon: ShieldCheck,
      })),
  ];

  return (
    <>
      <PageHeader
        eyebrow="Settings"
        title="Preferences"
        sub="Customize your CareerOS experience."
      />

      <div className="space-y-4">
        <Card className="shadow-soft">
          <CardHeader className="px-5 pb-3 pt-5 sm:px-6 sm:pt-6">
            <CardTitle className="flex items-center gap-2 text-base">
              <Sun className="size-4 text-primary" /> Appearance
            </CardTitle>
            <CardDescription>Choose how CareerOS looks on this device.</CardDescription>
          </CardHeader>
          <CardContent className="px-5 pb-5 sm:px-6 sm:pb-6">
            <div
              role="radiogroup"
              aria-label="Theme preference"
              className="grid grid-cols-3 gap-2 sm:gap-3"
            >
              {themeOptions.map(({ value, label, Icon }) => {
                const selected = preference === value;
                const id = `theme-${value}`;
                const indicator = selected ? (
                  <CircleCheck className="size-4 shrink-0 text-primary" aria-hidden="true" />
                ) : (
                  <span className="inline-flex size-4 shrink-0 rounded-full border border-muted-foreground/40" />
                );
                return (
                  <div key={value} className="relative">
                    <input
                      id={id}
                      className="peer sr-only"
                      type="radio"
                      name="theme-preference"
                      value={value}
                      checked={selected}
                      onChange={() => setTheme(value)}
                    />
                    <label
                      htmlFor={id}
                      className={`block h-full min-h-11 cursor-pointer rounded-xl border p-2 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 sm:p-3 ${
                        selected
                          ? "border-primary bg-primary/5"
                          : "border-border bg-background hover:border-primary/50 hover:bg-accent/40"
                      }`}
                    >
                      <ThemePreview preference={value} />
                      <div className="flex min-h-10 flex-col items-center justify-center gap-1 sm:mt-2 sm:min-h-7 sm:flex-row sm:justify-between sm:gap-2">
                        <div className="flex w-full items-center justify-between sm:w-auto sm:justify-start sm:gap-2">
                          <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
                          <span className="hidden text-sm font-medium sm:inline">{label}</span>
                          <span className="sm:hidden">{indicator}</span>
                        </div>
                        <span className="w-full break-words text-center text-xs leading-4 sm:hidden">
                          {label}
                        </span>
                        <span className="hidden sm:block">{indicator}</span>
                      </div>
                    </label>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-4 md:grid-cols-2">
          <Card className="flex flex-col shadow-soft">
            <CardHeader className="px-5 pb-3 pt-5 sm:px-6 sm:pt-6">
              <CardTitle className="flex items-center gap-2 text-base">
                <CreditCard className="size-4 text-primary" /> Plan &amp; billing
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col gap-4 px-5 pb-5 sm:px-6 sm:pb-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-semibold">
                    {plan === "PREMIUM"
                      ? "CareerOS Premium"
                      : plan === "FREE"
                        ? "CareerOS Free"
                        : "Plan unavailable"}
                  </p>
                  {plan === "FREE" && billing && (
                    <>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {billing.remaining_free_credits} of {billing.total_free_credits} free resume
                        analyses remaining
                      </p>
                      <Progress
                        aria-label="Free resume analyses used"
                        className="mt-2 max-w-sm"
                        value={
                          billing.total_free_credits
                            ? (billing.used_free_credits * 100) / billing.total_free_credits
                            : 100
                        }
                      />
                    </>
                  )}
                  {!billing && (
                    <p className="mt-1 text-sm text-muted-foreground">
                      {billingQuery.isError
                        ? "Plan information could not be loaded."
                        : USE_API
                          ? "Loading plan details…"
                          : "Plan information is unavailable in this workspace."}
                    </p>
                  )}
                </div>
                <Badge variant="outline" className={statusClass}>
                  {statusLabel}
                </Badge>
              </div>
              <div className="mt-auto flex flex-wrap items-center justify-between gap-3">
                {billing?.current_period_end && (
                  <span className="text-xs text-muted-foreground">
                    Renews or ends {new Date(billing.current_period_end).toLocaleDateString()}
                  </span>
                )}
                <Button asChild size="sm" variant="outline" className="ml-auto">
                  <Link to="/premium">Manage subscription</Link>
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card className="flex flex-col shadow-soft">
            <CardHeader className="px-5 pb-3 pt-5 sm:px-6 sm:pt-6">
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="size-4 text-primary" /> Connected accounts
              </CardTitle>
            </CardHeader>
            <CardContent className="flex-1 space-y-3 px-5 pb-5 sm:px-6 sm:pb-6">
              {accounts.map(({ id, label, Icon }) => (
                <div key={id} className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    {Icon ? (
                      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    ) : (
                      <span
                        aria-hidden="true"
                        className="grid size-4 shrink-0 place-items-center rounded-full font-bold text-[#4285F4]"
                      >
                        G
                      </span>
                    )}
                    <span className="text-sm">{label}</span>
                  </div>
                  <Badge className="border-success/30 bg-success/10 text-success" variant="outline">
                    Connected
                  </Badge>
                </div>
              ))}
              {accounts.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  {profile ? "No connected sign-in methods." : "Loading connected accounts…"}
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        <Card className="shadow-soft">
          <CardContent className="flex flex-col items-start justify-between gap-4 px-5 py-5 sm:flex-row sm:items-center sm:px-6">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <UserRound className="size-4 text-primary" /> Account preferences
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Manage your personal information and account security.
              </p>
            </div>
            <Button asChild variant="outline" size="sm" className="shrink-0">
              <Link to="/profile">
                <Check className="size-4" aria-hidden="true" /> Manage account
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
