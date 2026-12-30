import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import {
  LayoutGrid,
  Compass,
  Target,
  Map,
  KanbanSquare,
  Building2,
  BookOpen,
  FileText,
  MessagesSquare,
  CalendarDays,
  BarChart3,
  Settings,
  Sparkles,
  LogOut,
  Search,
  Bell,
  Briefcase,
  Check,
  Crown,
  UserRound,
  ChevronDown,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
  Menu,
  type LucideIcon,
} from "lucide-react";
import { Logo, LogoMark } from "@/components/brand";
import { AiAssistantPanel } from "@/components/ai-assistant-panel";
import { USE_API } from "@/services/backend";
import { profileQuery, useProfileUpdate } from "@/lib/user-data";
import { TARGET_ROLE_NAMES, findRoadmap } from "@/lib/roadmap/catalog";
import { ROLE_REQUIREMENTS, analyze, readiness, userSkillsQuery } from "@/lib/skills/model";
import { subscriptionStatusQuery } from "@/lib/subscription";
import { useUnreadNotifications } from "@/lib/notifications";
import { hasUnreadNotifications } from "@/lib/notification-state";
import { useSessionLogout } from "@/components/session-timeout";
import { AdminShell } from "@/components/admin-shell";
import { toast } from "sonner";
import { isMaintenanceRejection } from "@/services/api";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { useCandidateSidebar } from "@/lib/use-candidate-sidebar";
import type { FileRoutesByTo } from "@/routeTree.gen";

type NavigationItem = { to: keyof FileRoutesByTo; label: string; icon: LucideIcon };
type NavigationGroup = { label: string; items: NavigationItem[] };

const NAV_GROUPS: NavigationGroup[] = [
  {
    label: "Navigate",
    items: [
      { to: "/dashboard", label: "Overview", icon: LayoutGrid },
      { to: "/jobs", label: "Opportunities", icon: Compass },
      { to: "/applications", label: "Applications", icon: KanbanSquare },
      { to: "/companies", label: "Companies", icon: Building2 },
    ],
  },
  {
    label: "Career Growth",
    items: [
      { to: "/skills", label: "Skill gaps", icon: Target },
      { to: "/roadmap", label: "Roadmap", icon: Map },
      { to: "/learning", label: "Learning hub", icon: BookOpen },
      { to: "/resumes", label: "Resume", icon: FileText },
      { to: "/interviews", label: "Interview prep", icon: MessagesSquare },
    ],
  },
  {
    label: "Tools & Insights",
    items: [
      { to: "/calendar", label: "Calendar", icon: CalendarDays },
      { to: "/analytics", label: "Analytics", icon: BarChart3 },
    ],
  },
  {
    label: "Workspace",
    items: [
      { to: "/settings", label: "Settings", icon: Settings },
      { to: "/premium", label: "Premium", icon: Sparkles },
    ],
  },
];
const NAV: NavigationItem[] = NAV_GROUPS.flatMap(({ items }) => items);

const ADMIN_NAV_ITEMS: NavigationItem[] = [
  { to: "/admin", label: "Admin home", icon: ShieldCheck },
  { to: "/jobs", label: "Job catalog", icon: Compass },
  { to: "/companies", label: "Companies", icon: Building2 },
  { to: "/learning", label: "Resources", icon: BookOpen },
  { to: "/analytics", label: "Analytics", icon: BarChart3 },
  { to: "/settings", label: "Settings", icon: Settings },
];

function SidebarNavigation({
  collapsed = false,
  onNavigate,
  fill = false,
  mobile = false,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
  fill?: boolean;
  mobile?: boolean;
}) {
  return (
    <nav
      aria-label="Primary navigation"
      className={cn(
        "sidebar-navigation w-full min-w-0",
        mobile
          ? "mt-2 flex min-h-0 flex-1 flex-col gap-4 overflow-x-clip overflow-y-auto overscroll-contain"
          : fill
            ? "mt-3 flex min-h-0 flex-1 flex-col justify-between overflow-x-clip overflow-y-auto overscroll-contain"
            : "mt-3 space-y-2.5",
      )}
    >
      {NAV_GROUPS.map((group) => (
        <section key={group.label} className="w-full min-w-0">
          <p
            className={cn(
              cn(
                "sidebar-navigation-heading relative flex items-center font-semibold uppercase text-muted-foreground transition-[opacity,width,margin,padding] duration-[250ms] ease-in-out",
                mobile ? "mb-2 min-h-4 px-2.5 text-xs leading-4 tracking-wide" : "mb-1 h-3 px-2.5 text-[10px] leading-3 tracking-widest",
              ),
              collapsed
                ? "mx-auto w-5 justify-center px-0"
                : "w-full opacity-100",
            )}
            aria-hidden={collapsed}
          >
            <span className={cn("min-w-0 overflow-hidden whitespace-nowrap transition-opacity duration-[250ms] ease-in-out", collapsed ? "opacity-0" : "opacity-100")}>
              {group.label}
            </span>
            <span
              aria-hidden="true"
              className={cn(
                "absolute inset-x-0 top-1/2 mx-auto h-px w-5 rounded-full bg-sidebar-border transition-opacity duration-[250ms] ease-in-out",
                collapsed ? "opacity-100" : "opacity-0",
              )}
            />
          </p>
          <div className={cn("sidebar-navigation-items flex min-w-0 flex-col", mobile ? "gap-1" : "gap-0.5")}>
            {group.items.map(({ to, label, icon: Icon }) => (
              <Tooltip key={to}>
                <TooltipTrigger asChild>
                  <Link
                    to={to}
                    onClick={onNavigate}
                    className={cn(
                      cn(
                        "sidebar-navigation-link relative flex min-w-0 items-center rounded-lg text-sidebar-foreground transition-[padding,gap,background-color,color] duration-[250ms] ease-in-out hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        mobile ? "h-11 gap-3 px-2.5 text-[15px] leading-5 font-medium" : "h-7.5 text-sm leading-5",
                      ),
                      !mobile && (collapsed ? "gap-0 px-4" : "gap-2.5 px-2.5"),
                    )}
                    aria-label={collapsed ? label : undefined}
                    activeProps={{
                      className:
                        "bg-sidebar-accent font-semibold text-sidebar-accent-foreground before:absolute before:inset-y-1 before:left-0 before:w-0.5 before:rounded-full before:bg-primary",
                    }}
                  >
                    <Icon className="size-4 shrink-0 opacity-70" strokeWidth={1.75} />
                    <span
                      className={cn(
                        "sidebar-navigation-label overflow-hidden whitespace-nowrap transition-[max-width,opacity,visibility] duration-[250ms] ease-in-out",
                        collapsed
                          ? "invisible max-w-0 opacity-0"
                          : "visible max-w-[12rem] opacity-100 delay-100",
                      )}
                      aria-hidden={collapsed}
                    >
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

function TargetRoleMenu({ targetRole, available, pending, onSave, className }: {
  targetRole: string | null | undefined;
  available: boolean;
  pending: boolean;
  onSave: (role: string) => void;
  className?: string;
}) {
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <button type="button" disabled={!available || pending} aria-busy={pending}
        aria-label={`Target role: ${targetRole ?? "not selected"}. Change target role`}
        className={cn("inline-flex h-9 min-w-0 items-center gap-2 rounded-lg border border-border bg-surface px-3 text-sm shadow-sm transition-colors hover:bg-muted disabled:opacity-60", className)}>
        <Briefcase className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate"><span className="text-muted-foreground">{pending ? "Saving… " : "Target: "}</span><span className="font-medium">{targetRole ?? "Select a role"}</span></span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" className="w-64">
      <DropdownMenuLabel>Choose your target role</DropdownMenuLabel>
      {TARGET_ROLE_NAMES.map((roleName) => <DropdownMenuItem key={roleName} disabled={pending || targetRole === roleName}
        onSelect={() => onSave(roleName)} className="justify-between">
        {roleName}{targetRole === roleName && <Check className="size-4 text-primary" />}
      </DropdownMenuItem>)}
    </DropdownMenuContent>
  </DropdownMenu>;
}

export function AppShell({ children }: { children: ReactNode }) {
  const { collapsed, animate: animateSidebar, toggle: toggleSidebar } = useCandidateSidebar();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const signOut = useSessionLogout();
  const { data: profile } = useQuery(profileQuery);

  const unread = useUnreadNotifications();
  const showUnread = hasUnreadNotifications(unread.data?.count, unread.isError);

  const admin = profile?.role === "admin";

  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const nav = admin ? ADMIN_NAV_ITEMS : NAV;
  const pageContext =
    pathname === "/profile"
      ? "Profile"
      : nav.find(({ to }) => pathname === to || pathname.startsWith(`${to}/`))?.label ?? "CareerOS";
  const name = admin ? "Admin" : profile?.full_name || profile?.email?.split("@")[0] || "";
  const initials = name.slice(0, 1).toUpperCase() || "?";
  const subscriptionQuery = useQuery({
    ...subscriptionStatusQuery,
    enabled: USE_API && !!profile && !admin,
  });
  const isPremium = subscriptionQuery.data?.plan === "PREMIUM";
  const skills = useQuery({ ...userSkillsQuery, enabled: !!profile && !admin });
  const role = findRoadmap(profile?.target_role);
  const requirements = role ? ROLE_REQUIREMENTS[role.role] ?? [] : [];
  const analyzed = analyze(requirements, skills.data ?? [], role?.role, "role");
  const readinessScore = readiness(analyzed);
  const updateRole = useProfileUpdate({
    onSuccess: (targetRole) => toast.success(`Target role set to ${targetRole}`),
    onError: (error) => { if (!isMaintenanceRejection(error)) toast.error("Couldn't update your target role."); },
  });
  const readinessBadge = <span aria-live="polite" title={skills.isError ? "Couldn't load your skill readiness." : undefined}
    className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium ${skills.isError ? "bg-destructive/10 text-destructive" : "bg-tint-green text-tint-green-ink"}`}>
    {!skills.isError && <span className="size-1.5 rounded-full bg-success" />}
    {skills.isError ? "Unavailable" : readinessScore === null ? "Not assessed" : `${readinessScore}% Ready`}
  </span>;

  if (admin) return <AdminShell signOut={() => void signOut()}>{children}</AdminShell>;

  return (
    <TooltipProvider delayDuration={150}>
    <div className="flex h-dvh overflow-hidden bg-background">
      <aside
        data-collapsed={collapsed}
        data-animate={animateSidebar}
        className={cn(
          "candidate-sidebar sticky top-0 hidden h-dvh shrink-0 flex-col overflow-hidden border-r bg-sidebar px-1.5 py-2.5 md:flex",
          collapsed ? "w-16" : "w-60",
        )}
      >
        <div className={cn("flex h-9 shrink-0 items-center", collapsed ? "justify-between px-0" : "justify-between px-2")}>
          <div className="relative flex h-7 min-w-0 flex-1 items-center">
            <span className={cn("absolute left-0 transition-opacity duration-[250ms] ease-in-out", collapsed ? "pointer-events-none opacity-0" : "opacity-100")} aria-hidden={collapsed} inert={collapsed}>
              <Logo to="/dashboard" />
            </span>
            <span className={cn("absolute left-0 transition-opacity duration-[250ms] ease-in-out", collapsed ? "opacity-100" : "pointer-events-none opacity-0")} aria-hidden={!collapsed} inert={!collapsed}>
              <LogoMark to="/dashboard" />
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
            <TooltipContent
              side="right"
              className="border border-border bg-popover text-popover-foreground shadow-soft"
            >
              {collapsed ? "Expand sidebar" : "Collapse sidebar"}
            </TooltipContent>
          </Tooltip>
        </div>
        <SidebarNavigation collapsed={collapsed} fill />
        <div className="mt-auto shrink-0 border-t pt-2.5">
          <ProfileMenu
            name={name}
            initials={initials}
            signOut={signOut}
            collapsed={collapsed}
            premium={isPremium}
          />
        </div>
      </aside>

      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent side="left" className="flex h-dvh w-[min(18rem,85vw)] flex-col overflow-hidden bg-sidebar p-3 [&>button]:grid [&>button]:size-10 [&>button]:place-items-center">
          <SheetTitle className="sr-only">CareerOS navigation</SheetTitle>
          <div className="flex h-9 shrink-0 items-center px-1">
            <SheetClose asChild>
              <Logo to="/dashboard" />
            </SheetClose>
          </div>
          <div className="grid grid-cols-2 gap-2 border-b py-3">
            <AiAssistantPanel context={pageContext} name={name}>
              <button type="button" aria-label="Open CareerOS AI assistant" className="ask-ai-button inline-flex h-11 items-center justify-center gap-2 rounded-lg px-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Sparkles className="size-4" />Ask AI</button>
            </AiAssistantPanel>
            <Link to="/resumes" onClick={() => setMobileNavOpen(false)} className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-primary px-2 text-sm font-medium text-primary-foreground"><FileText className="size-4" />Tailor Resume</Link>
            <TargetRoleMenu targetRole={profile?.target_role} available={!!profile} pending={updateRole.isPending} onSave={(target_role) => updateRole.save({ target_role })} className="col-span-2 h-11 w-full" />
            <div className="col-span-2 flex items-center justify-between px-1 text-xs text-muted-foreground"><span>Skill readiness</span>{readinessBadge}</div>
          </div>
          <SidebarNavigation onNavigate={() => setMobileNavOpen(false)} fill mobile />
          <div className="mt-auto shrink-0 border-t pt-2.5">
            <ProfileMenu name={name} initials={initials} signOut={signOut} premium={isPremium} />
          </div>
        </SheetContent>
      </Sheet>

      <div
        data-scroll-restoration-id="authenticated-content"
        className="flex h-dvh min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
      >
        <div data-testid="candidate-mobile-header" className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-1 border-b bg-background px-2 md:hidden">
          <button
            aria-label="Open navigation"
            onClick={() => setMobileNavOpen(true)}
            className="grid size-11 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Menu className="size-5" />
          </button>
          <span className="min-w-0 flex-1 max-sm:[&_.careeros-logo]:w-24"><Logo to="/dashboard" /></span>
          <Link to="/jobs" aria-label="Search CareerOS" className="grid size-11 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Search className="size-5" /></Link>
          <Link to="/notifications" aria-label={showUnread ? `Notifications, ${unread.data?.count} unread` : "Notifications"}
            onClick={() => { if (unread.isEnabled) void unread.refetch(); }}
            className="relative grid size-11 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Bell className="size-5" />{showUnread && <span aria-hidden="true" className="absolute right-2 top-2 size-1.5 rounded-full bg-destructive" />}</Link>
          <ProfileMenu name={name} initials={initials} signOut={signOut} compact mobile premium={isPremium} />
        </div>
        <header className="sticky top-0 z-20 hidden flex-wrap items-center gap-x-4 gap-y-2 border-b bg-background/90 px-4 py-2.5 backdrop-blur-md md:flex md:px-6 lg:flex-nowrap lg:px-10 lg:py-3">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <TargetRoleMenu targetRole={profile?.target_role} available={!!profile} pending={updateRole.isPending} onSave={(target_role) => updateRole.save({ target_role })} />
            {readinessBadge}
          </div>
          <div className="order-3 flex w-full flex-wrap items-center gap-2 lg:order-none lg:w-auto lg:flex-nowrap">
            <Link
              to="/jobs"
              className="flex h-9 min-w-0 flex-1 basis-full items-center gap-2 rounded-lg border border-border bg-surface px-3 text-sm text-muted-foreground shadow-sm transition-colors hover:bg-muted sm:basis-auto lg:w-52 lg:flex-none"
            >
              <Search className="size-4 shrink-0" />
              <span className="truncate">Search CareerOS...</span>
            </Link>
            <AiAssistantPanel context={pageContext} name={name}>
              <button
                type="button"
                aria-label="Open CareerOS AI assistant"
                className="ask-ai-button inline-flex h-9 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <Sparkles className="size-4 text-primary" />
                <span className="whitespace-nowrap">Ask AI</span>
              </button>
            </AiAssistantPanel>
            <Link
              to="/resumes"
              className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-primary px-3.5 text-sm font-medium text-primary-foreground shadow-sm transition-opacity hover:opacity-90"
            >
              <FileText className="size-4" />
              <span className="whitespace-nowrap">Tailor Resume</span>
            </Link>
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2 lg:order-last">
            <Link
              to="/notifications"
              aria-label={showUnread ? `Notifications, ${unread.data?.count} unread` : "Notifications"}
              onClick={() => {
                if (unread.isEnabled) void unread.refetch();
              }}
              className="relative rounded-lg p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Bell className="size-4" />
              {showUnread && (
                <span
                  aria-hidden="true"
                  className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-destructive"
                />
              )}
            </Link>
            <ProfileMenu name={name} initials={initials} signOut={signOut} compact premium={isPremium} />
          </div>
        </header>
        <main key={pathname} className="w-full min-w-0 px-3 py-5 animate-rise max-sm:[&_.candidate-page-header]:mb-6 max-sm:[&_.candidate-page-header]:gap-3 sm:px-5 sm:py-8 md:px-10 md:py-10">{children}</main>
      </div>
    </div>
    </TooltipProvider>
  );
}

function ProfileMenu({
  name,
  initials,
  signOut,
  compact = false,
  mobile = false,
  collapsed = false,
  premium = false,
}: {
  name: string;
  initials: string;
  signOut: () => void;
  compact?: boolean;
  mobile?: boolean;
  collapsed?: boolean;
  premium?: boolean;
}) {
  const { data: profile } = useQuery(profileQuery);
  const navigate = useNavigate();

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <button
              aria-label="Open profile menu"
              className={
                mobile
                  ? "flex size-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  : compact
                  ? premium
                    ? "flex items-center rounded-full p-1 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    : "flex items-center gap-2 rounded-full border border-border bg-surface p-1 pr-2 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  : `group flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${collapsed ? "justify-center px-0" : ""}`
              }
            >
              <span className="relative inline-flex">
                <Avatar
                  className={`${compact ? "size-8" : "size-9"} ${
                    premium
                      ? "ring-2 ring-amber-400 ring-offset-2 ring-offset-background shadow-[0_0_10px_rgba(251,191,36,0.55)]"
                      : ""
                  }`}
                >
                  {profile?.avatar_url && <AvatarImage src={profile.avatar_url} alt={name || "Profile"} />}
                  <AvatarFallback className="bg-accent text-xs font-semibold text-accent-foreground">
                    {initials}
                  </AvatarFallback>
                </Avatar>
                {premium && (
                  <span className="absolute -right-1 -top-1 z-10 grid size-4 place-items-center rounded-full border border-background bg-amber-400 text-amber-950 shadow-sm">
                    <Crown className="size-2.5 fill-current" />
                  </span>
                )}
              </span>
              {!compact && (
                <div
                  aria-hidden={collapsed}
                  className={cn(
                    "min-w-0 flex-1 overflow-hidden transition-[max-width,opacity,visibility] duration-[250ms] ease-in-out",
                    collapsed ? "invisible max-w-0 opacity-0" : "visible max-w-[12rem] opacity-100",
                  )}
                >
                  <p className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
                    <span className="min-w-0 truncate">{name}</span>
                    {premium && (
                      <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-amber-300/70 bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-amber-800 dark:border-amber-400/30 dark:bg-amber-400/15 dark:text-amber-300">
                        <Sparkles className="size-2.5" />
                        Premium
                      </span>
                    )}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">{profile?.target_role}</p>
                </div>
              )}
              {!mobile && !collapsed && !(compact && premium) && (
                <ChevronDown
                  className={
                    compact
                      ? "size-3.5 text-muted-foreground"
                      : "size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
                  }
                />
              )}
            </button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent
          side="right"
          hidden={!collapsed}
          className="border border-border bg-popover text-popover-foreground shadow-soft"
        >
          {name}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" sideOffset={8} className="w-64">
        <DropdownMenuLabel className="font-normal">
          <div className="flex items-center gap-3">
            <Avatar className="size-10">
              {profile?.avatar_url && <AvatarImage src={profile.avatar_url} alt={name || "Profile"} />}
              <AvatarFallback className="bg-accent text-xs font-semibold text-accent-foreground">
                {initials}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{name}</p>
              <p className="truncate text-xs text-muted-foreground">{profile?.email}</p>
            </div>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            navigate({ to: "/profile" });
          }}
          className="gap-2"
        >
          <UserRound className="size-4 opacity-70" /> My profile
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            void (async () => {
              await signOut();
            })();
          }}
          className="gap-2 text-destructive focus:text-destructive"
        >
          <LogOut className="size-4 opacity-70" /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function PageHeader({
  eyebrow,
  title,
  sub,
  right,
}: {
  eyebrow: string;
  title: ReactNode;
  sub?: string;
  right?: ReactNode;
}) {
  return (
    <div className="candidate-page-header mb-10 flex flex-wrap items-end justify-between gap-4 animate-rise">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1 className="mt-2 text-2xl font-bold md:text-3xl">{title}</h1>
        {sub && <p className="mt-2 max-w-xl text-sm text-muted-foreground">{sub}</p>}
      </div>
      {right}
    </div>
  );
}
