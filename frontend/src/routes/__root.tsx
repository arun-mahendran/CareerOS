import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  useRouterState,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { RefreshCw, Wrench } from "lucide-react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { auth, platformMaintenance, USE_API, type MaintenanceSettings } from "@/services/backend";
import { profileQuery } from "@/lib/user-data";
import { MAINTENANCE_EVENT } from "@/services/api";
import { Logo } from "@/components/brand";
import { Toaster } from "@/components/ui/sonner";
import { ThemeProvider, THEME_INIT_SCRIPT } from "@/components/theme-provider";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <p className="eyebrow">404</p>
        <h1 className="mt-3 text-2xl font-semibold">This page isn't on your path</h1>
        <p className="mt-2 text-sm text-muted-foreground">It may have moved or never existed.</p>
        <Link to="/" className="mt-6 inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
          Go home
        </Link>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold">Something didn't load</h1>
        <p className="mt-2 text-sm text-muted-foreground">Try again in a moment.</p>
        <button
          onClick={() => {
            router.invalidate();
            reset();
          }}
          className="mt-6 inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
        >
          Try again
        </button>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "CareerOS — Your career journey, organized intelligently" },
      { name: "description", content: "Discover roles, close skill gaps, follow a roadmap and track applications in one career workspace." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600&family=JetBrains+Mono:wght@400;500;600&family=Manrope:wght@500;600;700;800&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  useEffect(() => {
    return auth.onChange((signedIn) => {
      router.invalidate();
      if (signedIn) {
        void queryClient.invalidateQueries({
          predicate: ({ queryKey }) => queryKey.length !== MAINTENANCE_QUERY_KEY.length
            || queryKey.some((part, index) => part !== MAINTENANCE_QUERY_KEY[index]),
        });
      }
    });
  }, [router, queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <MaintenanceGate><Outlet /></MaintenanceGate>
        <Toaster />
      </ThemeProvider>
    </QueryClientProvider>
  );
}

const MAINTENANCE_QUERY_KEY = ["system", "maintenance"];

function MaintenanceGate({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const clientRuntime = typeof window !== "undefined";
  const location = useRouterState({ select: (state) => state.location });
  const maintenanceAdminLogin = location.pathname === "/auth"
    && new URLSearchParams(location.searchStr).get("maintenanceAdmin") === "1";
  const status = useQuery({
    queryKey: MAINTENANCE_QUERY_KEY,
    queryFn: platformMaintenance.status,
    enabled: USE_API && clientRuntime,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 1,
  });
  const profile = useQuery({ ...profileQuery, enabled: USE_API && clientRuntime });
  const [blockedAction, setBlockedAction] = useState(false);

  useEffect(() => {
    const onMaintenance = (event: Event) => {
      const detail = (event as CustomEvent<MaintenanceSettings & { method?: string }>).detail;
      if (detail?.enabled) {
        queryClient.setQueryData(MAINTENANCE_QUERY_KEY, {
          enabled: true,
          message: detail.message,
          estimated_return_at: detail.estimated_return_at,
          support_email: detail.support_email,
        });
        if (detail.method && !["GET", "HEAD", "OPTIONS"].includes(detail.method.toUpperCase())) {
          setBlockedAction(true);
        }
      }
    };
    window.addEventListener(MAINTENANCE_EVENT, onMaintenance);
    return () => window.removeEventListener(MAINTENANCE_EVENT, onMaintenance);
  }, [queryClient]);

  useEffect(() => {
    if (status.data && !status.data.enabled) setBlockedAction(false);
  }, [status.data]);

  if (!USE_API) return children;
  if (!clientRuntime) return <StatusLoading />;
  if (profile.data?.role === "admin" && !profile.isPending) return children;
  if (status.isPending || profile.isPending) return <StatusLoading />;
  if (status.data?.enabled && profile.data?.role !== "admin") {
    if (maintenanceAdminLogin) return children;
    return <MaintenancePage status={status.data} blockedAction={blockedAction} retry={() => void status.refetch()} checking={status.isFetching} />;
  }
  if (status.isError) return <StatusUnavailable retry={() => void status.refetch()} />;
  return children;
}

function StatusLoading() {
  return (
    <div className="grid min-h-dvh place-items-center bg-background" role="status" aria-live="polite">
      <p className="text-sm text-muted-foreground">Checking CareerOS status…</p>
    </div>
  );
}

function StatusUnavailable({ retry }: { retry: () => void }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-background px-4" role="alert">
      <div className="max-w-md text-center">
        <Logo />
        <h1 className="mt-8 text-2xl font-semibold">We can’t check CareerOS status</h1>
        <p className="mt-2 text-sm text-muted-foreground">Your workspace is paused until its service status can be confirmed. Please try again.</p>
        <button type="button" onClick={retry} className="mt-6 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
          <RefreshCw className="size-4" /> Try again
        </button>
      </div>
    </div>
  );
}

function MaintenancePage({ status, blockedAction, retry, checking }: {
  status: MaintenanceSettings;
  blockedAction: boolean;
  retry: () => void;
  checking: boolean;
}) {
  const eta = status.estimated_return_at ? new Date(status.estimated_return_at) : null;
  const etaText = eta && !Number.isNaN(eta.getTime())
    ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(eta)
    : null;
  const supportEmail = status.support_email?.trim();

  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden bg-background px-4 py-10 sm:px-6" role="main">
      <div aria-hidden="true" className="pointer-events-none absolute -top-36 left-1/2 size-[28rem] -translate-x-1/2 rounded-full bg-primary/10 blur-3xl" />
      <section className="relative w-full max-w-xl rounded-3xl border bg-card p-6 shadow-soft sm:p-10">
        <Logo />
        <div className="mt-10 grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary">
          <Wrench className="size-6" aria-hidden="true" />
        </div>
        <p className="mt-7 text-xs font-semibold uppercase tracking-[0.18em] text-primary">Temporarily unavailable</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight sm:text-4xl">We’ll be back soon.</h1>
        <p className="mt-4 text-base leading-7 text-muted-foreground">
          {status.message?.trim() || "CareerOS is temporarily unavailable while we make some updates. Please check back soon."}
        </p>
        {etaText && (
          <div className="mt-6 rounded-xl border bg-background p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Estimated return</p>
            <p className="mt-1 text-sm font-semibold">{etaText}</p>
          </div>
        )}
        {supportEmail && (
          <p className="mt-5 text-sm text-muted-foreground">
            Need help? <a className="font-medium text-primary underline-offset-4 hover:underline" href={`mailto:${supportEmail}`}>{supportEmail}</a>
          </p>
        )}
        {blockedAction && (
          <p role="alert" className="mt-6 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
            Maintenance started before your last action could finish. That action was not saved; please try it again when CareerOS is available.
          </p>
        )}
        <button type="button" onClick={retry} disabled={checking} className="mt-8 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60">
          <RefreshCw className={`size-4 ${checking ? "animate-spin" : ""}`} /> Check again
        </button>
        <p className="mt-6 text-center text-xs text-muted-foreground">
          <a className="underline underline-offset-4" href="/auth?maintenanceAdmin=1">Administrator sign-in</a>
        </p>
      </section>
    </main>
  );
}
