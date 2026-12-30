import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { auth, USE_API } from "@/services/backend";
import { AppShell } from "@/components/app-shell";
import { AuthenticatedShellSkeleton } from "@/components/authenticated-shell-skeleton";
import { SessionTimeout } from "@/components/session-timeout";

export const Route = createFileRoute("/_authenticated")({
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  ssr: false,
  pendingComponent: AuthenticatedShellSkeleton,
  pendingMs: 0,
  pendingMinMs: 0,
  beforeLoad: async () => {
    const user = await auth.getUser();
    if (!user) throw redirect({ to: "/auth" });
    if (USE_API && user.role !== "admin" && !user.onboarded) throw redirect({ to: "/onboarding" });
    return { user };
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { user } = Route.useRouteContext();
  return <SessionTimeout key={user.id} userId={user.id}><AppShell><Outlet /></AppShell></SessionTimeout>;
}
