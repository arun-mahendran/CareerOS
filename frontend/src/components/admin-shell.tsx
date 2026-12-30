import { Link, useRouterState } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import {
  LayoutGrid,
  Briefcase,
  Building2,
  Radio,
  Users,
  Layers,
  Map,
  Bell,
  BarChart3,
  Settings,
  LogOut,
  Search,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Menu,
  CreditCard,
} from "lucide-react";
import { Logo, LogoMark } from "@/components/brand";
import { useQuery } from "@tanstack/react-query";
import { profileQuery } from "@/lib/user-data";
import { cn } from "@/lib/utils";
import { ADMIN_SIDEBAR_KEY, useSidebarPreference } from "@/lib/use-candidate-sidebar";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

const GROUPS = [
  { label: "Main", items: [{ to: "/admin", label: "Dashboard", icon: LayoutGrid, exact: true }] },
  { label: "Job ecosystem", items: [
    { to: "/admin/jobs", label: "Jobs", icon: Briefcase },
    { to: "/admin/companies", label: "Companies", icon: Building2 },
    { to: "/admin/sources", label: "Job Sources", icon: Radio },
  ] },
  { label: "Users & career", items: [
    { to: "/admin/users", label: "Users", icon: Users },
    { to: "/admin/roles", label: "Roles & Skills", icon: Layers },
    { to: "/admin/roadmaps", label: "Roadmaps", icon: Map },
  ] },
  { label: "Engagement", items: [
    { to: "/admin/notifications", label: "Notifications", icon: Bell },
    { to: "/admin/analytics", label: "Analytics", icon: BarChart3 },
  ] },
  {
    label: "Billing",
    items: [{ to: "/admin/payments", label: "Payments", icon: CreditCard }],
  },
  { label: "System", items: [{ to: "/admin/settings", label: "Settings", icon: Settings }] },
] as const;

function Nav({ collapsed, onNavigate, fill = false, mobileDrawer = false }: { collapsed: boolean; onNavigate?: () => void; fill?: boolean; mobileDrawer?: boolean }) {
  return (
    <nav
      className={cn(
        "w-full min-w-0",
        fill
          ? "mt-3 flex min-h-0 flex-1 flex-col justify-between overflow-x-clip overflow-y-auto overscroll-contain"
          : mobileDrawer
            ? "mt-4 flex min-h-0 flex-1 flex-col gap-4 overflow-x-hidden overflow-y-auto overscroll-contain pr-1"
            : "mt-6 space-y-5",
      )}
    >
      {GROUPS.map((g) => (
        <section key={g.label} className="w-full min-w-0">
          {fill ? (
            <p
              aria-hidden={collapsed}
              className={cn(
                "relative mb-1 flex h-3 items-center px-2.5 text-[10px] leading-3 font-semibold uppercase tracking-widest text-muted-foreground transition-[opacity,width,margin,padding] duration-[250ms] ease-in-out",
                mobileDrawer && "mb-2 h-4 text-xs leading-4 tracking-wide",
                collapsed && "mx-auto w-5 justify-center px-0",
              )}
            >
              <span className={cn("min-w-0 overflow-hidden whitespace-nowrap transition-opacity duration-[250ms] ease-in-out", collapsed ? "opacity-0" : "opacity-100")}>{g.label}</span>
              <span aria-hidden="true" className={cn("absolute inset-x-0 top-1/2 mx-auto h-px w-5 rounded-full bg-sidebar-border transition-opacity duration-[250ms] ease-in-out", collapsed ? "opacity-100" : "opacity-0")} />
            </p>
          ) : (
            <p className={cn("mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground", mobileDrawer && "mb-2 text-xs leading-4 tracking-wide")}>{g.label}</p>
          )}
          <div className={cn(fill ? "flex min-w-0 flex-col gap-0.5" : "space-y-0.5")}>
            {g.items.map(({ to, label, icon: Icon, ...rest }) => (
              <Tooltip key={to}>
                <TooltipTrigger asChild>
                  <Link
                    to={to}
                    onClick={onNavigate}
                    activeOptions={{ exact: "exact" in rest }}
                    aria-label={collapsed ? label : undefined}
                    className={cn(
                      "relative flex min-w-0 items-center rounded-lg text-sm text-sidebar-foreground transition-[padding,gap,background-color,color] duration-[250ms] ease-in-out hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      fill ? "h-7.5" : mobileDrawer ? "h-11 text-[15px] font-medium" : "py-2",
                      collapsed ? "justify-center gap-0 px-4" : "gap-2.5 px-2.5",
                    )}
                    activeProps={{ className: "bg-sidebar-accent font-medium text-sidebar-accent-foreground" }}
                  >
                    <Icon className="size-4 shrink-0 opacity-70" strokeWidth={1.75} />
                    <span className={cn("sidebar-navigation-label overflow-hidden whitespace-nowrap leading-5 transition-[max-width,opacity,visibility] duration-[250ms] ease-in-out", collapsed ? "invisible max-w-0 opacity-0" : "visible max-w-[12rem] opacity-100 delay-100")} aria-hidden={collapsed}>
                      {label}
                    </span>
                  </Link>
                </TooltipTrigger>
                <TooltipContent
                  side="right"
                  hidden={!collapsed}
                  className="border border-border bg-popover text-popover-foreground shadow-soft"
                >
                  {label}
                </TooltipContent>
              </Tooltip>
            ))}
          </div>
        </section>
      ))}
    </nav>
  );
}

function AdminMenu({ signOut, compact }: { signOut: () => void; compact?: boolean }) {
  const { data: profile } = useQuery(profileQuery);
  const email = profile?.email ?? "";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button aria-label="Open admin menu" className={cn("flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", compact && "justify-center px-0")}>
          <Avatar className="size-8"><AvatarFallback className="bg-primary text-xs font-semibold text-primary-foreground">A</AvatarFallback></Avatar>
          <div
            aria-hidden={compact}
            className={cn(
              "min-w-0 flex-1 overflow-hidden transition-[max-width,opacity,visibility] duration-[250ms] ease-in-out",
              compact ? "invisible max-w-0 opacity-0" : "visible max-w-[12rem] opacity-100",
            )}
          >
            <p className="truncate text-sm font-medium">Platform Admin</p>
            <p className="truncate text-xs text-muted-foreground">Super admin</p>
          </div>
          {!compact && <ChevronDown className="size-4 text-muted-foreground" />}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top" className="w-60">
        <DropdownMenuLabel className="font-normal">
          <p className="text-sm font-medium">Platform Admin</p>
          <p className="text-xs text-muted-foreground">{email}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild><Link to="/admin/settings">Admin settings</Link></DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={signOut} className="gap-2 text-destructive focus:text-destructive"><LogOut className="size-4" /> Log out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AdminShell({ children, signOut }: { children: ReactNode; signOut: () => void }) {
  const { collapsed, animate: animateSidebar, toggle: toggleSidebar } = useSidebarPreference(ADMIN_SIDEBAR_KEY);
  const [open, setOpen] = useState(false);
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  return (
    <TooltipProvider delayDuration={150}>
    <div className="flex h-dvh overflow-hidden bg-background">
      <aside data-collapsed={collapsed} data-animate={animateSidebar} className="admin-sidebar sticky top-0 hidden h-dvh shrink-0 flex-col overflow-hidden border-r bg-sidebar px-1.5 py-2.5 md:flex">
        <div className={cn("flex h-9 shrink-0 items-center", collapsed ? "justify-between px-0" : "justify-between px-2")}>
          <div className="relative flex h-7 min-w-0 flex-1 items-center">
            <span className={cn("absolute left-0 flex items-center gap-2 transition-opacity duration-[250ms] ease-in-out", collapsed ? "pointer-events-none opacity-0" : "opacity-100")} aria-hidden={collapsed} inert={collapsed}>
              <Logo to="/admin" />
              <span className="rounded border px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">Admin</span>
            </span>
            <span className={cn("absolute left-0 transition-opacity duration-[250ms] ease-in-out", collapsed ? "opacity-100" : "pointer-events-none opacity-0")} aria-hidden={!collapsed} inert={!collapsed}>
              <LogoMark to="/admin" />
            </span>
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                aria-expanded={!collapsed}
                onClick={toggleSidebar}
                className="grid size-6 shrink-0 place-items-center rounded-md border border-sidebar-border bg-sidebar-accent/40 text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {collapsed ? <ChevronRight className="size-4" /> : <ChevronLeft className="size-4" />}
              </button>
            </TooltipTrigger>
            <TooltipContent side="right" className="border border-border bg-popover text-popover-foreground shadow-soft">
              {collapsed ? "Expand sidebar" : "Collapse sidebar"}
            </TooltipContent>
          </Tooltip>
        </div>
        <Nav collapsed={collapsed} fill />
        <div className="mt-auto shrink-0 border-t pt-2.5"><AdminMenu signOut={signOut} compact={collapsed} /></div>
      </aside>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="flex h-dvh min-h-0 w-64 flex-col overflow-hidden bg-sidebar p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <SheetTitle className="sr-only">Admin navigation</SheetTitle>
          <div className="shrink-0 pr-8"><Logo to="/admin" /></div>
          <Nav collapsed={false} onNavigate={() => setOpen(false)} mobileDrawer />
          <div className="mt-auto shrink-0 border-t pt-3"><AdminMenu signOut={signOut} /></div>
        </SheetContent>
      </Sheet>

      <div className="h-dvh min-h-0 min-w-0 flex-1 overflow-y-auto">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b bg-background/80 px-5 py-3 backdrop-blur-md md:px-8">
          <button aria-label="Open navigation" onClick={() => setOpen(true)} className="rounded-md p-1.5 hover:bg-muted md:hidden"><Menu className="size-5" /></button>
          <Link to="/admin/jobs" className="flex flex-1 items-center gap-2 rounded-lg bg-surface px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted">
            <Search className="size-4" /> <span className="truncate">Search jobs, companies, sources…</span>
          </Link>
          <Link to="/admin/notifications" aria-label="Notifications" className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground"><Bell className="size-4" /></Link>
        </header>
        <main key={pathname} className="mx-auto max-w-7xl px-5 py-8 md:px-8">{children}</main>
      </div>
    </div>
    </TooltipProvider>
  );
}
