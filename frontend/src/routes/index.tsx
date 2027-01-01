import { createFileRoute, Link } from "@tanstack/react-router";
import type { KeyboardEvent, MouseEvent } from "react";
import {
  ArrowRight,
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  CalendarDays,
  Compass,
  Check,
  Crown,
  FileText,
  KanbanSquare,
  LayoutGrid,
  Map,
  Mic,
  MessagesSquare,
  Menu,
  ShieldCheck,
  Sparkles,
  Settings,
  Target,
  ExternalLink,
  type LucideIcon,
} from "lucide-react";
import { Logo } from "@/components/brand";
import { InstallAppButton } from "@/components/pwa-manager";
import { usePwa } from "@/components/pwa-context";
import { LandingFaq } from "@/components/landing-faq";
import { LandingFooter } from "@/components/landing-footer";
import { useLandingAuthStatus } from "@/hooks/use-landing-auth-status";
import { PUBLIC_PRICING_PLANS } from "@/lib/public-pricing";
import { cn } from "@/lib/utils";
import { useEffect, useRef, useState } from "react";
import bannerUrl from "@/assets/careeros-banner.png";
import ctaCareerTeamUrl from "@/assets/cta-career-team.png";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "CareerOS – AI-Powered Career Management Platform" },
      {
        name: "description",
        content:
          "CareerOS (MyCareerOS) is an AI career management platform for job discovery, skill gap analysis, resume review, interview prep and application tracking for freshers.",
      },
      { property: "og:title", content: "CareerOS – AI-Powered Career Management Platform" },
      {
        property: "og:description",
        content: "CareerOS (MyCareerOS) is an AI career management platform for job discovery, skill gap analysis, resume review, interview prep and application tracking for freshers.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://mycareeros.in/" },
      { property: "og:image", content: "https://mycareeros.in/images/careeros-social-card.jpg" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: "CareerOS — your career journey, organized intelligently" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "CareerOS – AI-Powered Career Management Platform" },
      { name: "twitter:description", content: "CareerOS (MyCareerOS) is an AI career management platform for job discovery, skill gap analysis, resume review, interview prep and application tracking for freshers." },
      { name: "twitter:image", content: "https://mycareeros.in/images/careeros-social-card.jpg" },
    ],
    links: [{ rel: "canonical", href: "https://mycareeros.in/" }],
  }),
  component: Landing,
});

const NAV = [
  { href: "#preview", label: "Workspace" },
  { href: "#how", label: "How it works" },
  { href: "#features", label: "Features" },
  { href: "#pricing", label: "Pricing" },
  { href: "#faq", label: "FAQ" },
];

function handleSectionNavigation(event: MouseEvent<HTMLAnchorElement>) {
  const href = event.currentTarget.getAttribute("href");
  const target = href?.startsWith("#") ? document.getElementById(href.slice(1)) : null;
  if (!target) return;

  event.preventDefault();
  const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "auto"
    : "smooth";
  target.scrollIntoView?.({ behavior, block: "start" });
  window.history.pushState(null, "", href);
  event.currentTarget.closest("details")?.removeAttribute("open");
}

const STEPS = [
  { t: "Discover roles", d: "Browse openings from companies' public job boards and follow the companies you care about." },
  { t: "Check your skill gaps", d: "Rate your current skills and compare them with what a role asks for." },
  { t: "Prepare with a roadmap", d: "Pick a target role, follow ordered topics, log study time and use the learning hub." },
  { t: "Apply and track", d: "Apply on the company's own careers site, then record each stage in your tracker." },
];

type Feature = { icon: LucideIcon; t: string; d: string; tint: string; href: string };
const FEATURES: Feature[] = [
  { icon: Compass, t: "Job discovery", d: "Explore roles from official company boards, filter listings, save jobs and open the source application page.", tint: "bg-tint-blue text-tint-blue-ink", href: "/features/job-discovery" },
  { icon: Target, t: "Skill gap analysis", d: "Compare your current skills with role requirements and see where to focus next.", tint: "bg-tint-violet text-tint-violet-ink", href: "/features/skill-gap-analysis" },
  { icon: Map, t: "Career roadmaps", d: "Structured paths for common roles with progress you update as you learn.", tint: "bg-tint-green text-tint-green-ink", href: "/features/learning-roadmaps" },
  { icon: FileText, t: "AI resume analysis", d: "Review resume structure, readability and content, then edit your resume and export it as a PDF.", tint: "bg-tint-orange text-tint-orange-ink", href: "/features/resume-analysis" },
  { icon: MessagesSquare, t: "AI interview preparation", d: "Practice role-specific questions and get AI feedback to improve your answers.", tint: "bg-tint-blue text-tint-blue-ink", href: "/features/interview-preparation" },
  { icon: KanbanSquare, t: "Job application tracker", d: "Keep each application, stage and upcoming date together in one organized view.", tint: "bg-tint-violet text-tint-violet-ink", href: "/features/application-tracking" },
];

const PRINCIPLES = [
  { icon: ExternalLink, t: "You apply at the source", d: "CareerOS links to each company's official careers page instead of re-posting listings." },
  { icon: Sparkles, t: "AI that stays grounded", d: "Suggestions only use what you've entered, never invent experience, and stay editable." },
  { icon: ShieldCheck, t: "Your workspace is private", d: "Saved roles, progress, resumes and applications are visible only to your account." },
];

function Landing() {
  const authStatus = useLandingAuthStatus();
  const { isReady: pwaReady } = usePwa();
  const [activeSection, setActiveSection] = useState<string | null>(null);
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const mobileNavigationButtonRef = useRef<HTMLButtonElement>(null);
  const signedIn = authStatus === "authenticated";
  const authReady = authStatus !== "loading";
  const navigationReady = authReady && pwaReady;
  const cta = signedIn ? "/dashboard" : "/auth";
  const ctaLabel = signedIn ? "Open workspace" : "Get started";

  useEffect(() => {
    if (!("IntersectionObserver" in window)) return;

    const sections = NAV.map(({ href }) => document.getElementById(href.slice(1))).filter(
      (section): section is HTMLElement => section !== null,
    );
    if (sections.length === 0) return;

    const updateActiveSection = () => {
      const marker = Math.max(72, window.innerHeight * 0.3);
      const currentSection = sections
        .filter((section) => section.getBoundingClientRect().top <= marker)
        .at(-1);
      setActiveSection(currentSection?.id ?? null);
    };

    const observer = new IntersectionObserver(updateActiveSection, {
      rootMargin: "-72px 0px -70% 0px",
      threshold: 0,
    });
    sections.forEach((section) => observer.observe(section));
    updateActiveSection();

    return () => observer.disconnect();
  }, []);

  const handleMobileNavigationKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" && mobileNavigationOpen) {
      setMobileNavigationOpen(false);
      mobileNavigationButtonRef.current?.focus();
    }
  };

  const handleMobileSectionNavigation = (event: MouseEvent<HTMLAnchorElement>) => {
    handleSectionNavigation(event);
    setMobileNavigationOpen(false);
  };

  const sectionLinkClassName = (href: string, mobile = false) =>
    cn(
      "relative rounded-md px-2 py-2 text-sm transition-[color,background-color] duration-200 ease-out motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      "after:absolute after:inset-x-3 after:bottom-1 after:h-0.5 after:origin-left after:scale-x-0 after:rounded-full after:bg-current after:transition-transform after:duration-200 after:ease-out after:content-[''] motion-reduce:after:transition-none",
      mobile ? "px-3 hover:bg-secondary" : "lg:px-3",
      activeSection === href.slice(1)
        ? "text-foreground after:scale-x-100"
        : "text-muted-foreground hover:text-foreground hover:after:scale-x-100",
    );

  return (
    <div className="min-h-screen overflow-x-clip bg-background">
      <header
        className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70"
      >
        <div className="mx-auto grid h-16 max-w-6xl grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 px-3 max-sm:gap-1 max-sm:[&>.careeros-logo]:w-20 sm:gap-4 sm:px-6">
          <Logo />
          <nav aria-label="Page sections" className="col-start-2 hidden items-center justify-self-center gap-0 lg:flex xl:gap-1">
            {NAV.map((n) => (
              <a
                key={n.href}
                href={n.href}
                onClick={handleSectionNavigation}
                aria-current={activeSection === n.href.slice(1) ? "location" : undefined}
                className={sectionLinkClassName(n.href)}
              >
                {n.label}
              </a>
            ))}
          </nav>
          <div
            className="relative col-start-2 justify-self-center lg:hidden"
            onKeyDown={handleMobileNavigationKeyDown}
          >
            <button
              ref={mobileNavigationButtonRef}
              type="button"
              aria-label="Toggle section navigation"
              aria-expanded={mobileNavigationOpen}
              aria-controls="mobile-section-navigation"
              onClick={() => setMobileNavigationOpen((open) => !open)}
              className="grid size-9 place-items-center rounded-md text-muted-foreground transition-[color,background-color] duration-200 ease-out hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
            >
              <Menu className="size-5" aria-hidden="true" />
            </button>
            <nav
              id="mobile-section-navigation"
              aria-label="Page sections"
              aria-hidden={!mobileNavigationOpen}
              inert={!mobileNavigationOpen}
              className={cn(
                "absolute left-1/2 top-full z-50 mt-2 flex min-w-48 -translate-x-1/2 flex-col rounded-lg border bg-background p-1 shadow-lg transition-[opacity,transform,visibility] duration-200 ease-out motion-reduce:transition-none",
                mobileNavigationOpen
                  ? "visible translate-y-0 opacity-100"
                  : "invisible -translate-y-1 opacity-0 pointer-events-none",
              )}
            >
              {NAV.map((n) => (
                <a
                  key={n.href}
                  href={n.href}
                  onClick={handleMobileSectionNavigation}
                  aria-current={activeSection === n.href.slice(1) ? "location" : undefined}
                  className={sectionLinkClassName(n.href, true)}
                >
                  {n.label}
                </a>
              ))}
            </nav>
          </div>
          <div
            aria-busy={!navigationReady}
            className="col-start-3 flex min-w-52 shrink-0 items-center justify-end gap-3 whitespace-nowrap max-sm:[&>a]:px-2 sm:min-w-80"
          >
            {navigationReady ? (
              <>
                <InstallAppButton className="inline-flex size-9 shrink-0 items-center justify-center gap-2 rounded-lg border text-sm font-medium transition-[color,background-color,border-color] duration-200 ease-out hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none sm:h-10 sm:w-auto sm:px-3" />
                {authStatus === "anonymous" && (
                  <Link
                    to="/auth"
                    className="rounded-lg px-3 py-2 text-sm font-semibold text-foreground transition-[color,background-color,border-color] duration-200 ease-out hover:bg-secondary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
                  >
                    Sign in
                  </Link>
                )}
                <Link
                  to={cta}
                  className="inline-flex h-10 items-center rounded-lg bg-ink px-4 text-sm font-medium text-ink-foreground transition-[color,background-color,border-color] duration-200 ease-out hover:bg-ink/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transition-none"
                >
                  {signedIn ? "Open workspace" : "Get started"}
                </Link>
              </>
            ) : (
              <div
                data-testid="navbar-actions-placeholder"
                aria-hidden="true"
                className="flex shrink-0 items-center gap-3"
              >
                <span className="size-9 rounded-lg border bg-muted/60" />
                <span className="h-9 w-11 rounded-lg bg-muted/60 sm:w-14" />
                <span className="h-10 w-28 rounded-lg bg-muted/60 sm:w-32" />
              </div>
            )}
          </div>
        </div>
      </header>

      <main>
        <div className="landing-hero-background">
          <section className="mx-auto max-w-6xl px-5 pt-14 pb-16 text-center sm:px-6 sm:pt-20">
            <p className="eyebrow animate-rise">Your career, intelligently organized</p>
            <h1 className="mx-auto mt-5 max-w-3xl text-balance text-[2.25rem] font-bold leading-[1.1] tracking-tight sm:text-5xl lg:text-[3.4rem] animate-rise [animation-delay:80ms]">
              Organize your job search and <span className="text-gradient">grow with a clear plan.</span>
            </h1>
            <p className="mx-auto mt-5 max-w-xl text-pretty text-base leading-relaxed text-muted-foreground animate-rise [animation-delay:160ms]">
              Discover job opportunities, identify skill gaps, optimize your resume, build personalized learning roadmaps, prepare for interviews and track your applications — all in one intelligent career workspace.
            </p>
            <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center animate-rise [animation-delay:240ms]">
              <Link to={cta} className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-ink px-6 text-sm font-medium text-ink-foreground shadow-soft transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
                {ctaLabel} <ArrowRight className="size-4" aria-hidden />
              </Link>
              <a href="#features" className="inline-flex h-11 items-center justify-center rounded-lg border bg-card px-6 text-sm font-medium transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                Explore features
              </a>
            </div>
          </section>

          <section id="preview" aria-labelledby="preview-title" className="scroll-mt-20 px-5 pb-20 sm:px-6">
            <h2 id="preview-title" className="sr-only">Workspace preview</h2>
            <div className="relative mx-auto max-w-5xl animate-rise [animation-delay:320ms]">
              <div className="pointer-events-none absolute -inset-x-10 -top-10 bottom-0 bg-glow" aria-hidden />
              <WorkspacePreview />
            </div>
          </section>
        </div>

        <section id="how" aria-labelledby="how-title" className="scroll-mt-16 border-y bg-surface">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-6">
            <div className="max-w-2xl">
              <p className="eyebrow">How it works</p>
              <h2 id="how-title" className="mt-3 text-balance text-2xl font-bold tracking-tight sm:text-3xl">
                From first search to a tracked application.
              </h2>
            </div>
            <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((s, i) => (
                <li key={s.t} className="rounded-xl border bg-card p-6">
                  <span className="grid size-8 place-items-center rounded-full bg-accent font-mono text-xs font-semibold text-accent-foreground">
                    {i + 1}
                  </span>
                  <h3 className="mt-5 text-base font-semibold">{s.t}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{s.d}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="features" aria-labelledby="features-title" className="scroll-mt-16 mx-auto max-w-6xl px-5 py-20 sm:px-6">
          <div className="max-w-2xl">
            <p className="eyebrow">Features</p>
            <h2 id="features-title" className="mt-3 text-balance text-2xl font-bold tracking-tight sm:text-3xl">
              Everything for your search, in one connected workspace.
            </h2>
          </div>
          <div className="mt-10 grid gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <a key={f.t} href={f.href} className="block bg-card p-6 transition-colors hover:bg-muted/50 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
                <span className={cn("grid size-9 place-items-center rounded-lg", f.tint)}>
                  <f.icon className="size-[18px]" aria-hidden />
                </span>
                <h3 className="mt-5 text-base font-semibold">{f.t}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.d}</p>
              </a>
            ))}
          </div>
        </section>

        <section aria-labelledby="principles-title" className="border-t bg-surface">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 sm:px-6 lg:grid-cols-[1fr_2fr]">
            <div>
              <p className="eyebrow">Our approach</p>
              <h2 id="principles-title" className="mt-3 text-balance text-2xl font-bold tracking-tight sm:text-3xl">
                Clear about what it does.
              </h2>
            </div>
            <ul className="grid gap-6 sm:grid-cols-3">
              {PRINCIPLES.map((p) => (
                <li key={p.t}>
                  <p.icon className="size-5 text-primary" aria-hidden />
                  <h3 className="mt-4 text-sm font-semibold">{p.t}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{p.d}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="pricing" aria-labelledby="pricing-title" className="scroll-mt-20 border-y bg-surface">
          <div className="mx-auto max-w-6xl px-5 py-14 sm:px-6 sm:py-16">
            <div className="mx-auto max-w-2xl text-center">
              <p className="eyebrow">Pricing &amp; Plans</p>
              <h2 id="pricing-title" className="mt-3 text-balance text-3xl font-bold tracking-tight sm:text-4xl">
                Invest in your next career move.
              </h2>
              <p className="mx-auto mt-4 max-w-xl text-pretty text-base leading-relaxed text-muted-foreground">
                Start for free and unlock powerful career tools with CareerOS Premium.
              </p>
            </div>

            <div className="mx-auto mt-8 grid max-w-[860px] items-stretch gap-5 lg:grid-cols-2 lg:gap-6">
              {PUBLIC_PRICING_PLANS.map((plan) => (
                <PricingCard
                  key={plan.id}
                  premium={plan.id === "PREMIUM"}
                  title={`CareerOS ${plan.name}`}
                  description={plan.description}
                  price={plan.priceLabel}
                  {...(plan.intervalLabel ? { interval: plan.intervalLabel } : {})}
                  features={plan.features}
                  actionLabel={plan.id === "PREMIUM" ? "Explore Premium" : "Get started for free"}
                  actionTo={plan.id === "PREMIUM" ? "/premium" : cta}
                />
              ))}
            </div>
          </div>
        </section>

        <LandingFaq />

        <section className="mx-auto max-w-6xl px-5 py-20 sm:px-[21px]">
          <div className="relative isolate overflow-hidden rounded-3xl bg-[#0b1026] text-ink-foreground shadow-soft">
            <div className="grid md:grid-cols-2">
              <div className="relative z-10 flex min-h-[280px] flex-col items-start justify-center px-6 py-6 sm:px-10 lg:px-14">
                <h2 className="max-w-xl text-balance text-2xl font-bold leading-tight tracking-tight sm:text-3xl lg:text-4xl">
                  Turn your career goals into actionable plans.
                </h2>
                <p className="mt-4 max-w-md text-xs leading-relaxed text-slate-300 sm:text-sm">
                  Create an account, choose a target role and start organizing your search.
                </p>
                <Link to={cta} className="mt-6 inline-flex h-11 items-center gap-2 rounded-lg bg-primary px-5 text-[13px] font-semibold text-primary-foreground shadow-soft transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b1026]">
                  {ctaLabel} <ArrowRight className="size-4" aria-hidden />
                </Link>
              </div>
              <div className="relative min-h-56 sm:min-h-72 md:min-h-[280px]">
                <img src={ctaCareerTeamUrl} alt="Career teammates collaborating at computers in an office" className="absolute inset-0 size-full object-cover" />
                <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-b from-[#0b1026] via-[#0b1026]/35 to-transparent md:bg-none" />
              </div>
            </div>
          </div>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}

function PricingCard({
  title,
  description,
  price,
  interval,
  features,
  actionLabel,
  actionTo,
  premium = false,
}: {
  title: string;
  description: string;
  price: string;
  interval?: string;
  features: readonly string[];
  actionLabel: string;
  actionTo: "/auth" | "/dashboard" | "/premium";
  premium?: boolean;
}) {
  return (
    <article className={cn(
      "flex h-full flex-col rounded-2xl border bg-card p-6 shadow-soft",
      premium && "border-primary/70 shadow-float",
    )}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-lg font-semibold">{title}</h3>
        {premium && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
            <Crown className="size-3.5" aria-hidden /> Premium
          </span>
        )}
      </div>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</p>
      <div className="mt-4">
        <p className="font-display text-[2.5rem] leading-none font-bold tracking-tight sm:text-5xl">{price}</p>
        {interval ? (
          <p className="mt-1 whitespace-pre-line text-xs leading-5 text-muted-foreground">{interval}</p>
        ) : (
          <p className="mt-1 text-xs leading-5 text-muted-foreground">Free forever</p>
        )}
      </div>
      <ul className="mt-4 flex-1 space-y-2.5 border-t pt-4 text-sm">
        {features.map((feature) => (
          <li key={feature} className="flex items-start gap-2.5 leading-relaxed">
            <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
            <span>{feature}</span>
          </li>
        ))}
      </ul>
      <Link
        to={actionTo}
        className={cn(
          "mt-5 inline-flex h-11 w-full items-center justify-center rounded-lg px-5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          premium
            ? "bg-primary text-primary-foreground shadow-soft hover:opacity-90"
            : "border bg-background hover:bg-secondary",
        )}
      >
        {actionLabel}
      </Link>
    </article>
  );
}

function WorkspacePreview() {
  const navGroups = [
    { title: "Navigate", items: [[LayoutGrid, "Overview"], [Compass, "Opportunities"], [KanbanSquare, "Applications"], [Building2, "Companies"]] },
    { title: "Career growth", items: [[Target, "Skill gaps"], [Map, "Roadmap"], [BookOpen, "Learning hub"], [FileText, "Resume"], [MessagesSquare, "Interview prep"]] },
    { title: "Tools & insights", items: [[CalendarDays, "Calendar"], [BarChart3, "Analytics"]] },
    { title: "Workspace", items: [[Settings, "Settings"], [Sparkles, "Premium"]] },
  ] as const;
  const jobs = [
    ["Risk Partnerships Manager", "Stripe", "Singapore"],
    ["Specialist Solutions Architect", "Stripe", "US-NY"],
    ["GTM Territory Operations", "Stripe", "Chicago, Remote"],
  ];
  const journey = [
    { icon: BarChart3, title: "Analyze your skills", description: "Find gaps for your target role.", tint: "bg-tint-blue", ink: "text-tint-blue-ink" },
    { icon: BookOpen, title: "Explore companies", description: "Roles from official portals.", tint: "bg-tint-green", ink: "text-tint-green-ink" },
    { icon: FileText, title: "Follow your roadmap", description: "Steps to close your gaps.", tint: "bg-tint-violet", ink: "text-tint-violet-ink" },
    { icon: Mic, title: "Track applications", description: "Every stage, saved to offer.", tint: "bg-tint-orange", ink: "text-tint-orange-ink" },
  ];
  return (
    <div className="relative overflow-hidden rounded-2xl border bg-card text-left shadow-float" aria-label="CareerOS dashboard preview">
      <div className="flex min-h-[457px]">
        <aside className="hidden w-48 shrink-0 flex-col overflow-hidden border-r bg-sidebar p-2 md:flex">
          <div className="mb-3 flex h-9 items-center px-2 [&>.careeros-logo]:w-28">
            <Logo to={null} />
          </div>
          <div className="flex flex-1 flex-col justify-between">
            {navGroups.map((group) => (
              <section key={group.title}>
                <p className="mb-0.5 px-2 text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">{group.title}</p>
                <ul className="space-y-0">
                  {group.items.map(([Icon, label]) => <li key={label} className={cn("flex items-center gap-2 rounded-lg px-2 text-[11px] leading-[17px]", label === "Overview" ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground" : "text-sidebar-foreground/80")}><Icon className="size-3.5 shrink-0" />{label}</li>)}
                </ul>
              </section>
            ))}
          </div>
          <div className="mt-2 flex items-center gap-2 border-t px-2 pt-2 text-[11px]"><span className="grid size-7 place-items-center rounded-full bg-primary/10 font-semibold text-primary">U</span><span><b className="block">User</b><span className="text-muted-foreground">Frontend Engineer</span></span></div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col bg-background p-2.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b pb-2 text-[11px] text-muted-foreground">
            <span className="rounded-lg border bg-card px-2 py-1.5 text-foreground">Target: <b>Frontend Engineer</b></span>
            <span className="rounded-full bg-tint-green px-2 py-1.5 font-semibold text-tint-green-ink">46% Ready</span>
            <span className="hidden rounded-lg border bg-card px-3 py-2 sm:block">Search CareerOS…</span>
            <span className="rounded-lg border bg-card px-2 py-1.5 font-medium text-foreground"><Sparkles className="mr-1 inline size-3 text-primary" />Ask AI</span>
            <span className="rounded-lg bg-primary px-2 py-1.5 font-semibold text-primary-foreground">Tailor Resume</span>
            <span className="relative grid size-7 place-items-center text-muted-foreground"><Bell className="size-4" /><span className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-destructive" /></span>
            <span className="relative grid size-8 shrink-0 place-items-center rounded-full border-2 border-amber-400 bg-card p-0.5 shadow-sm"><span className="grid size-full place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">U</span><Crown className="absolute -right-1 -top-1 size-3 rounded-full bg-amber-400 p-0.5 text-amber-950" /></span>
          </div>
          <section className="relative isolate flex min-h-40 items-center overflow-hidden rounded-xl shadow-soft sm:min-h-40">
            <img src={bannerUrl} alt="" className="absolute inset-0 -z-10 h-full w-full object-cover object-[70%_center]" />
            <div className="absolute inset-0 -z-10 bg-banner-overlay" />
            <div className="max-w-lg px-3 py-2 text-ink-foreground sm:px-4">
              <span className="rounded-full border border-amber-200/20 bg-ink/70 px-2.5 py-1 text-[10px] font-semibold uppercase text-amber-100">Welcome back, User</span>
              <h3 className="mt-1.5 text-[15px] font-bold leading-tight sm:text-base">Find the right opportunities,<br /><span className="text-gradient">build the right skills.</span></h3>
              <p className="mt-1 text-[9.5px] leading-snug opacity-90">Find jobs, improve your skills, prepare for interviews, and manage your applications — all in one place.</p>
              <div className="mt-2 flex gap-2"><span className="rounded-lg bg-primary px-2 py-1 text-[10px] font-semibold text-primary-foreground">Explore jobs</span><span className="rounded-lg bg-card px-2 py-1 text-[10px] font-medium text-foreground">View my roadmap</span></div>
            </div>
          </section>
          <div className="mt-4 flex items-center justify-between"><h3 className="flex items-center gap-2 font-display text-sm font-bold"><span className="h-4 w-1 rounded-full bg-primary" />Recently posted jobs</h3><span className="text-xs text-primary">View all</span></div>
          <div className="mt-1 grid gap-1.5 lg:grid-cols-3">
            {jobs.map(([title, company, location]) => <article key={title} className="min-w-0 rounded-lg border bg-card p-2 shadow-soft"><div className="flex gap-1.5"><span className="grid size-6 shrink-0 place-items-center rounded-md border bg-muted text-[10px] font-semibold">S</span><div className="min-w-0"><p className="line-clamp-2 text-[11px] font-semibold leading-tight">{title}</p><p className="mt-0.5 text-[10px] text-muted-foreground">{company}</p></div></div><p className="mt-1 truncate text-[10px] text-muted-foreground">{location}</p></article>)}
          </div>
          <div className="mt-3 flex flex-1 flex-col">
            <div className="flex items-center gap-1.5"><span className="h-4 w-1 rounded-full bg-primary" /><h3 className="font-display text-sm font-bold">Continue your journey</h3></div>
            <div className="mt-1 grid flex-1 grid-cols-4 gap-1.5">
              {journey.map(({ icon: Icon, title, description, tint, ink }) => <article key={title} className={cn("flex min-w-0 flex-col justify-center rounded-lg p-2.5", tint)}><span className={cn("mb-1 grid size-6 place-items-center rounded-md bg-card", ink)}><Icon className="size-3.5" /></span><h4 className="truncate text-[10px] font-semibold">{title}</h4><p className="mt-0.5 line-clamp-2 text-[9px] leading-tight text-muted-foreground">{description}</p></article>)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
