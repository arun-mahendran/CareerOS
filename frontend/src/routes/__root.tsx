import { QueryClient, QueryClientProvider, useQuery, useQueryClient, type Query } from "@tanstack/react-query";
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
import { useEffect, useRef, useState, type ReactNode } from "react";
import { RefreshCw, Wrench } from "lucide-react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { auth, platformMaintenance, USE_API, type MaintenanceSettings } from "@/services/backend";
import { profileQuery } from "@/lib/user-data";
import { MAINTENANCE_EVENT, SESSION_ENDED_EVENT } from "@/services/api";
import { Logo } from "@/components/brand";
import { Toaster } from "@/components/ui/sonner";
import { ThemeProvider, THEME_INIT_SCRIPT } from "@/components/theme-provider";
import { PwaManager } from "@/components/pwa-manager";
import { AuthenticatedShellSkeleton } from "@/components/authenticated-shell-skeleton";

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
      { name: "theme-color", content: "#f8f9fc" },
      { title: "CareerOS — Your career journey, organized intelligently" },
      { name: "description", content: "Discover roles, close skill gaps, follow a roadmap and track applications in one career workspace." },
      { property: "og:site_name", content: "CareerOS" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon-96x96.png", type: "image/png", sizes: "96x96" },
      { rel: "icon", href: "/favicon.ico?v=c661ad68", type: "image/x-icon", sizes: "16x16 32x32 48x48" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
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
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({
          "@context": "https://schema.org",
          "@graph": [
            { "@type": "WebSite", "@id": "https://mycareeros.in/#website", "url": "https://mycareeros.in/", "name": "CareerOS", "alternateName": "MyCareerOS" },
            { "@type": "SoftwareApplication", "@id": "https://mycareeros.in/#application", "name": "CareerOS", "url": "https://mycareeros.in/", "applicationCategory": "BusinessApplication", "operatingSystem": "Web" },
          ],
        }) }} />
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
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
      if (signedIn) {
        router.invalidate();
        void queryClient.invalidateQueries({
          predicate: ({ queryKey }) => queryKey.length !== MAINTENANCE_QUERY_KEY.length
            || queryKey.some((part, index) => part !== MAINTENANCE_QUERY_KEY[index]),
        });
      } else {
        auth.invalidate();
        const userQueries = { predicate: isUserQuery };
        void queryClient.cancelQueries(userQueries);
        queryClient.removeQueries(userQueries);
      }
    });
  }, [router, queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <PwaManager>
          <MaintenanceGate><Outlet /></MaintenanceGate>
          <Toaster />
        </PwaManager>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

const MAINTENANCE_QUERY_KEY = ["system", "maintenance"];

const USER_QUERY_KEY_ROOTS = new Set([
  "profile",
  "saved_jobs",
  "job-catalog",
  "opportunities",
  "opportunity",
  "roadmap_progress",
  "roadmap_progress_full",
  "roadmap_prefs",
  "roadmap_study_logs",
  "user_skills",
  "learning_resource_progress",
  "resumes",
  "interview_sessions",
  "calendar_events",
  "notifications",
  "subscription",
  "resume-analysis-latest",
  "ai",
  "admin",
  "admin-analytics",
]);

function isUserQuery(query: Query) {
  const root = query.queryKey[0];
  return typeof root === "string" && USER_QUERY_KEY_ROOTS.has(root);
}

function MaintenanceGate({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const clientRuntime = typeof window !== "undefined";
  const location = useRouterState({ select: (state) => state.location });
  const authenticatedRoute = useRouterState({
    select: (state) => state.matches.some((match) => match.routeId === "/_authenticated"),
  });
  const authenticatedRouteStatus = useRouterState({
    select: (state) => state.matches.find((match) => match.routeId === "/_authenticated")?.status,
  });
  const [clientHydrated, setClientHydrated] = useState(false);
  const publicLanding = location.pathname === "/";
  const authRoute = location.pathname === "/auth";
  const previousPath = useRef(location.pathname);
  const maintenanceAuthBlocked = authRoute
    && new URLSearchParams(location.searchStr).get("maintenance") === "1";
  const status = useQuery({
    queryKey: MAINTENANCE_QUERY_KEY,
    queryFn: platformMaintenance.status,
    enabled: USE_API && clientRuntime && authRoute,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 1,
  });
  const profileEnabled = USE_API && clientRuntime && authenticatedRoute;
  const profile = useQuery({ ...profileQuery, enabled: profileEnabled });
  const [rejectedSave, setRejectedSave] = useState(false);
  const [maintenanceDetected, setMaintenanceDetected] = useState(false);

  useEffect(() => {
    const onMaintenance = (event: Event) => {
      const detail = (event as CustomEvent<MaintenanceSettings & { saveRejected?: boolean }>).detail;
      if (detail?.enabled) {
        setMaintenanceDetected(true);
        setRejectedSave(detail.saveRejected === true);
        queryClient.setQueryData(MAINTENANCE_QUERY_KEY, {
          enabled: true,
          message: detail.message,
          estimated_return_at: detail.estimated_return_at,
          support_email: detail.support_email,
        });
      }
    };
    const onSessionEnded = () => {
      setRejectedSave(false);
      setMaintenanceDetected(false);
    };
    window.addEventListener(MAINTENANCE_EVENT, onMaintenance);
    window.addEventListener(SESSION_ENDED_EVENT, onSessionEnded);
    return () => {
      window.removeEventListener(MAINTENANCE_EVENT, onMaintenance);
      window.removeEventListener(SESSION_ENDED_EVENT, onSessionEnded);
    };
  }, [queryClient]);

  useEffect(() => {
    setClientHydrated(true);
  }, []);

  useEffect(() => {
    if (authRoute && previousPath.current !== "/auth") {
      setRejectedSave(false);
      setMaintenanceDetected(false);
    }
    previousPath.current = location.pathname;
  }, [authRoute, location.pathname]);

  useEffect(() => {
    if (status.data && !status.data.enabled) {
      setRejectedSave(false);
      setMaintenanceDetected(false);
    }
  }, [status.data]);

  if (
    authenticatedRoute &&
    (!clientRuntime || !clientHydrated || authenticatedRouteStatus !== "success")
  ) {
    return <AuthenticatedShellSkeleton />;
  }
  if (!USE_API) return children;
  if (publicLanding) return children;
  if (!clientRuntime) return children;
  const isAdmin = profile.data?.role === "admin";

  const maintenanceConfirmed = authRoute
    ? maintenanceAuthBlocked || (maintenanceDetected && status.data?.enabled === true)
    : authenticatedRoute && maintenanceDetected && status.data?.enabled === true;
  if (maintenanceConfirmed && !isAdmin) {
    const maintenanceStatus = status.data ?? {
      enabled: true,
      message: null,
      estimated_return_at: null,
      support_email: null,
    };
    return <MaintenancePage
      status={maintenanceStatus}
      rejectedSave={rejectedSave}
      retry={authRoute ? () => void status.refetch() : () => window.location.reload()}
      checking={authRoute && status.isFetching}
    />;
  }
  if (isAdmin) return children;
  return children;
}

function MaintenancePage({ status, rejectedSave, retry, checking }: {
  status: MaintenanceSettings;
  rejectedSave: boolean;
  retry: () => void;
  checking: boolean;
}) {
  const eta = status.estimated_return_at ? new Date(status.estimated_return_at) : null;
  const etaText = eta && !Number.isNaN(eta.getTime())
    ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(eta)
    : null;
  const supportEmail = status.support_email?.trim();

  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden bg-background px-4 py-8 sm:px-6">
      <div aria-hidden="true" className="pointer-events-none absolute -top-36 left-1/2 size-[28rem] -translate-x-1/2 rounded-full bg-primary/10 blur-3xl" />
      <section className="relative w-full max-w-lg rounded-3xl border bg-card p-6 shadow-soft sm:p-8">
        <Logo />
        <div className="mt-8 grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
          <Wrench className="size-6" aria-hidden="true" />
        </div>
        <p className="mt-6 text-xs font-semibold uppercase tracking-[0.18em] text-primary">Service update</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight">CareerOS is temporarily unavailable</h1>
        {status.message?.trim() && <p className="mt-4 text-base leading-7 text-muted-foreground">{status.message.trim()}</p>}
        {rejectedSave && (
          <p role="alert" className="mt-4 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
            Your last action could not be saved due to maintenance. Please try again once CareerOS is available.
          </p>
        )}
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
        <button type="button" onClick={retry} disabled={checking} className="mt-8 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-60 sm:w-auto">
          <RefreshCw className={`size-4 ${checking ? "animate-spin" : ""}`} /> Check again
        </button>
        <p className="mt-5 text-center text-xs text-muted-foreground sm:text-left">
          <a className="rounded-sm underline underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2" href="/auth">Back to login</a>
        </p>
      </section>
    </main>
  );
}
