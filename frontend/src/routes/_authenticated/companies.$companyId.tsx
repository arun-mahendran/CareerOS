import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from "recharts";
import {
  ArrowLeft,
  Briefcase,
  Building2,
  CalendarDays,
  Crown,
  ExternalLink,
  MapPin,
  Search,
} from "lucide-react";
import { AdminPagination } from "@/components/admin/ui";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CompanyCompatibilitySection } from "@/components/company-compatibility";
import { formatRelativeTime } from "@/lib/relative-time";
import { toCatalogJob } from "@/lib/job-catalog";
import { profileQuery } from "@/lib/user-data";
import {
  companyDirectory,
  USE_API,
  type CompanyIntelligence,
  type CompanySkillDemand,
  type InsightDistribution,
  type LiveJob,
} from "@/services/backend";
import { asCompany, FollowButton, Logo } from "./companies";

const COMPANY_TABS = ["overview", "insights", "skills", "compatibility", "positions"] as const;
type CompanyTab = (typeof COMPANY_TABS)[number];

export const Route = createFileRoute("/_authenticated/companies/$companyId")({
  validateSearch: z.object({ tab: z.enum(COMPANY_TABS).optional() }),
  component: CompanyInsights,
});

const JOBS_PER_PAGE = 10;
const SKILLS_PER_PAGE = 10;

function useDebouncedValue(value: string, delay = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timeout = window.setTimeout(() => setDebounced(value.trim()), delay);
    return () => window.clearTimeout(timeout);
  }, [value, delay]);
  return debounced;
}

function completeActivity(activity: CompanyIntelligence["posting_activity"]) {
  const counts = new Map(activity.map((item) => [item.date, item.count]));
  const now = new Date();
  return Array.from({ length: 31 }, (_, index) => {
    const date = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 30 + index),
    );
    const key = date.toISOString().slice(0, 10);
    return { date: key, count: counts.get(key) ?? 0 };
  });
}

function ActivityChart({
  data,
  coverage,
  compact = false,
}: {
  data: CompanyIntelligence;
  coverage: boolean;
  compact?: boolean;
}) {
  const points = useMemo(() => completeActivity(data.posting_activity), [data.posting_activity]);
  const verifiedCount = data.posting_activity.reduce((sum, item) => sum + item.count, 0);
  return (
    <section className="min-w-0 rounded-2xl border bg-card p-5 shadow-soft">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Verified posting activity · past 30 days</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Greenhouse and Ashby publication dates only. This shows currently active posts by
            verified posting date.
          </p>
        </div>
        <span className="rounded-full bg-muted px-2.5 py-1 text-xs tabular-nums text-muted-foreground">
          {verifiedCount} posts
        </span>
      </div>
      {coverage && data.verified_posting_coverage < data.open_positions && (
        <p className="mt-2 text-xs text-muted-foreground">
          Verified posting dates are available for {data.verified_posting_coverage} of{" "}
          {data.open_positions} open positions.
        </p>
      )}
      {verifiedCount === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">
          No verified postings in the past 30 days.
        </p>
      ) : (
        <ChartContainer
          config={{ count: { label: "Posts", color: "var(--primary)" } }}
          className={`mt-4 w-full aspect-auto ${compact ? "h-40" : "h-56"}`}
        >
          <BarChart data={points} margin={{ top: 4, right: 8, bottom: 0, left: -12 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="date"
              tickLine={false}
              axisLine={false}
              fontSize={10}
              minTickGap={compact ? 24 : 18}
              tickFormatter={(value: string) => value.slice(5)}
            />
            <YAxis
              allowDecimals={false}
              tickLine={false}
              axisLine={false}
              fontSize={10}
              width={28}
            />
            <ChartTooltip content={<ChartTooltipContent />} />
            <Bar dataKey="count" fill="var(--color-count)" radius={[3, 3, 0, 0]} maxBarSize={18} />
          </BarChart>
        </ChartContainer>
      )}
    </section>
  );
}

function Distribution({ title, data }: { title: string; data: InsightDistribution }) {
  const chartData = data.items;
  const onlyUnknown = data.total > 0 && data.known === 0;
  return (
    <section className="min-w-0 rounded-2xl border bg-card p-5 shadow-soft">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">{title}</h2>
          {data.total > 0 && data.known < data.total && (
            <p className="mt-1 text-xs text-muted-foreground">
              Specified for {data.known} of {data.total} open positions
            </p>
          )}
        </div>
        <span className="rounded-full bg-muted px-2.5 py-1 text-xs tabular-nums text-muted-foreground">
          {data.total} jobs
        </span>
      </div>
      {data.total === 0 ? (
        <p className="py-9 text-sm text-muted-foreground">No active positions to analyze.</p>
      ) : onlyUnknown ? (
        <p className="py-9 text-sm text-muted-foreground">
          This company’s active listings do not include specified {title.toLowerCase()} data yet.
        </p>
      ) : (
        <ChartContainer
          config={{ count: { label: "Jobs", color: "var(--primary)" } }}
          className="mt-4 h-60 w-full aspect-auto"
        >
          <BarChart
            data={chartData}
            layout="vertical"
            margin={{ left: 0, right: 12, top: 2, bottom: 2 }}
          >
            <CartesianGrid horizontal={false} stroke="var(--border)" />
            <XAxis
              type="number"
              allowDecimals={false}
              tickLine={false}
              axisLine={false}
              fontSize={11}
            />
            <YAxis
              type="category"
              dataKey="name"
              width={150}
              tickLine={false}
              axisLine={false}
              fontSize={11}
              tickFormatter={(value: string) =>
                value.length > 26 ? `${value.slice(0, 25)}…` : value
              }
            />
            <ChartTooltip content={<ChartTooltipContent />} />
            <Bar dataKey="count" fill="var(--color-count)" radius={[0, 4, 4, 0]}>
              {chartData.map((item) => (
                <Cell
                  key={item.name}
                  fill={item.name === "Unknown" ? "var(--muted-foreground)" : "var(--color-count)"}
                />
              ))}
            </Bar>
          </BarChart>
        </ChartContainer>
      )}
    </section>
  );
}

function MetricCard({
  label,
  value,
  Icon,
}: {
  label: string;
  value: number;
  Icon: typeof Briefcase;
}) {
  return (
    <div className="rounded-2xl border bg-card p-4 shadow-soft sm:p-5">
      <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
        <span>{label}</span>
        <Icon className="size-4 shrink-0" aria-hidden="true" />
      </div>
      <p className="mt-2 text-2xl font-bold tabular-nums">{value}</p>
    </div>
  );
}

function SkillStats({ data }: { data: CompanySkillDemand }) {
  const stats = [
    ["Skills identified", data.unique_skills],
    ["Jobs analyzed", data.analyzed_jobs],
    ["Extraction coverage", `${data.extraction_coverage_percent}%`],
    [
      "Most demanded skill",
      data.top_skills[0]?.skill ?? (data.awaiting_jobs ? "Pending analysis" : "—"),
    ],
  ] as const;
  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {stats.map(([label, value]) => (
        <div key={label} className="min-w-0 rounded-xl border bg-background p-3.5">
          <p className="truncate text-xs text-muted-foreground">{label}</p>
          <p className="mt-1 truncate text-lg font-semibold">{value}</p>
          {label === "Extraction coverage" && (
            <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
              Share of eligible jobs analyzed, not extraction accuracy.
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

function CompanyInsights() {
  const { companyId } = Route.useParams();
  const { tab: tabParam } = Route.useSearch();
  const tab: CompanyTab = tabParam ?? "overview";
  const navigate = useNavigate({ from: Route.fullPath });
  const [jobPage, setJobPage] = useState(1);
  const [jobSearch, setJobSearch] = useState("");
  const [jobDepartment, setJobDepartment] = useState("");
  const [skillQuery, setSkillQuery] = useState("");
  const [category, setCategory] = useState("");
  const [department, setDepartment] = useState("");
  const [skillPage, setSkillPage] = useState(1);
  const [jobsSkill, setJobsSkill] = useState("");
  const debouncedJobSearch = useDebouncedValue(jobSearch);
  const debouncedSkillQuery = useDebouncedValue(skillQuery);

  const insight = useQuery({
    queryKey: ["companies", companyId, "intelligence"],
    queryFn: () => companyDirectory.intelligence(companyId),
    enabled: USE_API,
    staleTime: 60_000,
  });
  const company = insight.data?.company;
  const companyJobs = useQuery({
    queryKey: [
      "companies",
      company?.id,
      "jobs",
      tab === "overview" ? "preview" : "positions",
      jobPage,
      debouncedJobSearch,
      jobDepartment,
      jobsSkill,
    ],
    queryFn: () =>
      companyDirectory.jobs(
        company!.id,
        tab === "overview" ? 1 : jobPage,
        tab === "overview" ? 5 : JOBS_PER_PAGE,
        {
          ...(debouncedJobSearch && { q: debouncedJobSearch }),
          ...(jobDepartment && { department: jobDepartment }),
          ...(jobsSkill && { skill: jobsSkill }),
        },
      ),
    enabled: USE_API && !!company && (tab === "overview" || tab === "positions"),
    staleTime: 30_000,
    placeholderData: (previous) => previous,
  });
  const skillDemand = useQuery({
    queryKey: [
      "companies",
      company?.id,
      "skill-demand",
      debouncedSkillQuery,
      category,
      department,
      skillPage,
    ],
    queryFn: () =>
      companyDirectory.skillDemand(company!.id, {
        ...(debouncedSkillQuery && { q: debouncedSkillQuery }),
        ...(category && { category }),
        ...(department && { department }),
        page: skillPage,
        page_size: SKILLS_PER_PAGE,
      }),
    enabled: USE_API && !!company && tab === "skills",
    staleTime: 60_000,
    placeholderData: (previous) => previous,
  });
  const profile = useQuery({
    ...profileQuery,
    enabled: USE_API && tab === "compatibility",
    staleTime: 30_000,
  });

  useEffect(() => {
    if (tab !== "positions" || !companyJobs.data) return;
    const lastPage = Math.max(1, Math.ceil(companyJobs.data.total / JOBS_PER_PAGE));
    if (jobPage > lastPage) setJobPage(lastPage);
  }, [companyJobs.data, jobPage, tab]);

  const setTab = (next: string) => {
    if (!COMPANY_TABS.includes(next as CompanyTab)) return;
    void navigate({
      search: (previous) => ({
        ...previous,
        tab: next === "overview" ? undefined : (next as CompanyTab),
      }),
    });
  };

  if (!USE_API)
    return (
      <div className="rounded-2xl border bg-card p-8 text-center">
        Company intelligence requires the CareerOS server.{" "}
        <Link to="/companies" className="text-primary underline">
          Back to companies
        </Link>
      </div>
    );
  if (insight.isPending)
    return (
      <div className="space-y-4">
        <Skeleton className="h-36 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    );
  if (insight.isError || !insight.data || !company)
    return (
      <div className="rounded-2xl border bg-card p-8 text-center">
        <p className="font-semibold">Company insights unavailable</p>
        <p className="mt-1 text-sm text-muted-foreground">
          This company may no longer exist, or its information could not be loaded.
        </p>
        <div className="mt-4 flex justify-center gap-3">
          <Link to="/companies" className="text-sm text-primary underline">
            Back to companies
          </Link>
          <button type="button" onClick={() => insight.refetch()} className="text-sm underline">
            Try again
          </button>
        </div>
      </div>
    );

  const data = insight.data;
  const companyRecord = asCompany(company);
  const lastSync = formatRelativeTime(data.last_successful_sync);
  const metrics = [
    { label: "Open positions", value: data.open_positions, Icon: Briefcase },
    { label: "Posted in 30 days", value: data.recently_posted, Icon: CalendarDays },
    { label: "Hiring locations", value: data.hiring_locations, Icon: MapPin },
    { label: "Hiring departments", value: data.hiring_departments, Icon: Building2 },
  ];
  const departmentOptions = data.departments.items
    .map((item) => item.name)
    .filter((name) => name !== "Other" && name !== "Unknown");
  const positionItems = companyJobs.data?.items ?? [];
  const activityPreview = data.posting_activity.reduce((sum, item) => sum + item.count, 0);

  return (
    <div className="space-y-6">
      <Link
        to="/companies"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-primary"
      >
        <ArrowLeft className="size-4" /> Back to companies
      </Link>

      <section className="rounded-2xl border bg-card p-5 shadow-soft sm:p-6">
        <div className="flex flex-wrap items-start gap-4">
          <Logo c={companyRecord} size="lg" />
          <div className="min-w-0 flex-1">
            <p className="eyebrow">Company intelligence</p>
            <h1 className="mt-1 break-words text-2xl font-bold tracking-tight md:text-3xl">
              {company.name}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              {company.industry && company.industry !== "Not specified" && (
                <span>{company.industry}</span>
              )}
              {company.headquarters && company.headquarters !== "Not specified" && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="size-3.5" />
                  {company.headquarters}
                </span>
              )}
            </div>
          </div>
          <FollowButton c={companyRecord} />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t pt-4 text-sm">
          {company.website_url && (
            <a
              href={company.website_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-primary hover:underline"
            >
              Official website <ExternalLink className="size-3" />
            </a>
          )}
          {company.careers_url && (
            <a
              href={company.careers_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-primary hover:underline"
            >
              Careers website <ExternalLink className="size-3" />
            </a>
          )}
          <span className="text-xs text-muted-foreground">
            {lastSync ? `Last successful sync ${lastSync}` : "Successful sync time unavailable"}
          </span>
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map(({ label, value, Icon }) => (
          <MetricCard key={label} label={label} value={value} Icon={Icon} />
        ))}
      </div>

      <Tabs value={tab} onValueChange={setTab} className="min-w-0 space-y-5">
        <div className="overflow-x-auto">
          <TabsList
            aria-label="Company intelligence sections"
            className="h-auto min-w-max justify-start gap-1 rounded-none border-b bg-transparent p-0 text-muted-foreground"
          >
            <TabsTrigger
              value="overview"
              className="rounded-none border-b-2 border-transparent px-3 py-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
            >
              Overview
            </TabsTrigger>
            <TabsTrigger
              value="insights"
              className="rounded-none border-b-2 border-transparent px-3 py-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
            >
              Hiring Insights
            </TabsTrigger>
            <TabsTrigger
              value="skills"
              className="rounded-none border-b-2 border-transparent px-3 py-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
            >
              Skill Demand
            </TabsTrigger>
            <TabsTrigger
              value="compatibility"
              className="gap-1.5 rounded-none border-b-2 border-transparent px-3 py-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
            >
              My Compatibility <Crown className="size-3.5 text-amber-500" aria-label="Premium" />
            </TabsTrigger>
            <TabsTrigger
              value="positions"
              className="rounded-none border-b-2 border-transparent px-3 py-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
            >
              Open Positions
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="overview" className="mt-0 space-y-5 focus-visible:outline-none">
          <div className="grid gap-4 xl:grid-cols-5">
            <section className="rounded-2xl border bg-card p-5 shadow-soft xl:col-span-2">
              <h2 className="font-semibold">Company overview</h2>
              {company.description ? (
                <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
                  {company.description}
                </p>
              ) : (
                <p className="mt-3 text-sm text-muted-foreground">
                  No additional company overview is available.
                </p>
              )}
              <dl className="mt-4 space-y-2 border-t pt-4 text-sm">
                {company.industry && company.industry !== "Not specified" && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Industry</dt>
                    <dd className="text-right font-medium">{company.industry}</dd>
                  </div>
                )}
                {company.headquarters && company.headquarters !== "Not specified" && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Headquarters</dt>
                    <dd className="text-right font-medium">{company.headquarters}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Verified posts · 30 days</dt>
                  <dd className="font-medium tabular-nums">{activityPreview}</dd>
                </div>
              </dl>
            </section>
            <div className="xl:col-span-3">
              <ActivityChart data={data} coverage compact />
            </div>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border bg-card p-5 shadow-soft">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-semibold">Top hiring departments</h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Based on active CareerOS listings.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab("insights")}
                  className="shrink-0 text-sm font-medium text-primary hover:underline"
                >
                  View insights
                </button>
              </div>
              {data.departments.known === 0 ? (
                <p className="mt-5 text-sm text-muted-foreground">
                  Department data is not specified in active listings yet.
                </p>
              ) : (
                <ol className="mt-4 divide-y">
                  {data.departments.items
                    .filter((item) => item.name !== "Unknown")
                    .slice(0, 5)
                    .map((item, index) => (
                      <li
                        key={item.name}
                        className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                      >
                        <span className="flex min-w-0 items-center gap-2 text-sm">
                          <span className="grid size-6 shrink-0 place-items-center rounded-md bg-muted text-xs text-muted-foreground">
                            {index + 1}
                          </span>
                          <span className="truncate">{item.name}</span>
                        </span>
                        <span className="shrink-0 text-sm font-semibold tabular-nums">
                          {item.count}{" "}
                          <span className="font-normal text-muted-foreground">jobs</span>
                        </span>
                      </li>
                    ))}
                </ol>
              )}
            </section>
            <section className="rounded-2xl border bg-card shadow-soft">
              <div className="flex items-center justify-between gap-3 border-b p-5">
                <div>
                  <h2 className="font-semibold">Recent opportunities</h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    A preview of current open roles.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setJobsSkill("");
                    setJobPage(1);
                    setTab("positions");
                  }}
                  className="shrink-0 text-sm font-medium text-primary hover:underline"
                >
                  View all jobs
                </button>
              </div>
              {companyJobs.isPending ? (
                <div className="space-y-3 p-5">
                  <Skeleton className="h-12" />
                  <Skeleton className="h-12" />
                </div>
              ) : companyJobs.isError ? (
                <p className="p-5 text-sm text-destructive">
                  Recent opportunities are unavailable.{" "}
                  <button type="button" onClick={() => companyJobs.refetch()} className="underline">
                    Try again
                  </button>
                </p>
              ) : positionItems.length ? (
                <JobRows items={positionItems.slice(0, 5)} />
              ) : (
                <p className="p-5 text-sm text-muted-foreground">No open positions right now.</p>
              )}
            </section>
          </div>
        </TabsContent>

        <TabsContent value="insights" className="mt-0 space-y-5 focus-visible:outline-none">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border bg-card p-4">
              <p className="text-xs text-muted-foreground">Verified postings · 30 days</p>
              <p className="mt-1 text-xl font-semibold tabular-nums">{activityPreview}</p>
            </div>
            <div className="rounded-xl border bg-card p-4">
              <p className="text-xs text-muted-foreground">Open positions with verified dates</p>
              <p className="mt-1 text-xl font-semibold tabular-nums">
                {data.verified_posting_coverage}
              </p>
            </div>
            <div className="rounded-xl border bg-card p-4">
              <p className="text-xs text-muted-foreground">Date coverage</p>
              <p className="mt-1 text-xl font-semibold tabular-nums">
                {data.open_positions
                  ? Math.round((data.verified_posting_coverage / data.open_positions) * 100)
                  : 0}
                %
              </p>
            </div>
          </div>
          <ActivityChart data={data} coverage />
          <div className="grid gap-4 xl:grid-cols-2">
            <Distribution title="Department distribution" data={data.departments} />
            <Distribution title="Hiring location distribution" data={data.locations} />
            <Distribution title="Work arrangements" data={data.work_arrangements} />
            <Distribution title="Employment types" data={data.employment_types} />
          </div>
        </TabsContent>

        <TabsContent value="skills" className="mt-0 space-y-5 focus-visible:outline-none">
          <section className="space-y-5 rounded-2xl border bg-card p-4 shadow-soft sm:p-5">
            <div>
              <h2 className="font-bold">Skill demand</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Demand reflects analyzed CareerOS listings only; it does not represent the company’s
                full workforce or all hiring requirements.
              </p>
            </div>
            {skillDemand.isPending ? (
              <Skeleton className="h-56 rounded-xl" />
            ) : skillDemand.isError ? (
              <div className="rounded-xl border p-6 text-sm text-destructive">
                Skill demand is unavailable.{" "}
                <button type="button" onClick={() => skillDemand.refetch()} className="underline">
                  Try again
                </button>
              </div>
            ) : skillDemand.data ? (
              <>
                <SkillStats data={skillDemand.data} />
                {skillDemand.data.top_skills.length > 0 ? (
                  <section className="rounded-xl border p-4">
                    <h3 className="font-semibold">Most demanded skills</h3>
                    <ChartContainer
                      config={{ jobs: { label: "Jobs requesting", color: "var(--primary)" } }}
                      className="mt-3 h-72 w-full aspect-auto"
                    >
                      <BarChart
                        data={skillDemand.data.top_skills}
                        layout="vertical"
                        margin={{ left: 0, right: 16, top: 2, bottom: 2 }}
                      >
                        <CartesianGrid horizontal={false} stroke="var(--border)" />
                        <XAxis
                          type="number"
                          allowDecimals={false}
                          tickLine={false}
                          axisLine={false}
                          fontSize={11}
                        />
                        <YAxis
                          type="category"
                          dataKey="skill"
                          width={150}
                          tickLine={false}
                          axisLine={false}
                          fontSize={11}
                          tickFormatter={(value: string) =>
                            value.length > 26 ? `${value.slice(0, 25)}…` : value
                          }
                        />
                        <ChartTooltip content={<ChartTooltipContent />} />
                        <Bar
                          dataKey="jobs_requesting"
                          name="Jobs requesting"
                          fill="var(--color-jobs)"
                          radius={[0, 4, 4, 0]}
                        />
                      </BarChart>
                    </ChartContainer>
                  </section>
                ) : (
                  <div className="rounded-xl border p-6 text-center text-sm text-muted-foreground">
                    {skillDemand.data.awaiting_jobs > 0
                      ? `${skillDemand.data.awaiting_jobs} jobs are awaiting skill analysis.`
                      : skillDemand.data.insufficient_jobs > 0
                        ? "Available descriptions do not contain enough identifiable skills."
                        : "No skill demand data is available yet."}
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <label className="relative min-w-48 flex-1">
                    <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <input
                      value={skillQuery}
                      onChange={(event) => {
                        setSkillQuery(event.target.value);
                        setSkillPage(1);
                      }}
                      placeholder="Search skills"
                      aria-label="Search skills"
                      className="h-9 w-full rounded-lg border bg-background pl-9 pr-3 text-sm"
                    />
                  </label>
                  <select
                    aria-label="Filter skill category"
                    value={category}
                    onChange={(event) => {
                      setCategory(event.target.value);
                      setSkillPage(1);
                    }}
                    className="h-9 rounded-lg border bg-background px-3 text-sm"
                  >
                    <option value="">All skills</option>
                    <option value="__technical__">Technical skills</option>
                    <option value="__professional__">Professional skills</option>
                    <optgroup label="Canonical category">
                      {skillDemand.data.categories.map((value) => (
                        <option key={value}>{value}</option>
                      ))}
                    </optgroup>
                  </select>
                  <select
                    aria-label="Filter department"
                    value={department}
                    onChange={(event) => {
                      setDepartment(event.target.value);
                      setSkillPage(1);
                    }}
                    className="h-9 rounded-lg border bg-background px-3 text-sm"
                  >
                    <option value="">All departments</option>
                    {skillDemand.data.departments.map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                </div>
                <div className="overflow-x-auto rounded-xl border">
                  <table className="w-full min-w-[680px] text-left text-sm">
                    <thead className="bg-muted/50 text-xs text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3">Skill</th>
                        <th className="px-4 py-3">Category</th>
                        <th className="px-4 py-3">Jobs requesting</th>
                        <th className="px-4 py-3">Demand</th>
                        <th className="px-4 py-3">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {skillDemand.data.items.map((item) => (
                        <tr key={item.skill_id}>
                          <td className="px-4 py-3 font-medium">{item.skill}</td>
                          <td className="px-4 py-3 text-muted-foreground">{item.category}</td>
                          <td className="px-4 py-3 tabular-nums">{item.jobs_requesting}</td>
                          <td className="px-4 py-3 tabular-nums">{item.demand_percent}%</td>
                          <td className="px-4 py-3">
                            <div className="flex gap-3 whitespace-nowrap">
                              <button
                                type="button"
                                className="text-primary hover:underline"
                                onClick={() => {
                                  setJobsSkill(item.skill);
                                  setJobSearch("");
                                  setJobDepartment("");
                                  setJobPage(1);
                                  setTab("positions");
                                }}
                              >
                                View jobs
                              </button>
                              <Link
                                to="/learning"
                                search={{ skill: item.skill }}
                                className="text-primary hover:underline"
                              >
                                Find resources
                              </Link>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {skillDemand.data.total === 0 && (
                    <p className="p-6 text-center text-sm text-muted-foreground">
                      No analyzed skills match these filters.
                    </p>
                  )}
                </div>
                {skillDemand.data.total > 0 && (
                  <AdminPagination
                    total={skillDemand.data.total}
                    page={skillPage - 1}
                    pageSize={SKILLS_PER_PAGE}
                    itemLabel="skills"
                    onPageChange={(next) => setSkillPage(next + 1)}
                    hideNavigationWhenSinglePage
                  />
                )}
              </>
            ) : null}
          </section>
        </TabsContent>

        <TabsContent value="compatibility" className="mt-0 space-y-5 focus-visible:outline-none">
          {profile.isPending ? (
            <Skeleton className="h-72 rounded-2xl" />
          ) : profile.isError ? (
            <div className="rounded-2xl border p-5 text-sm text-destructive">
              Your profile could not be checked for compatibility.{" "}
              <button type="button" onClick={() => profile.refetch()} className="underline">
                Try again
              </button>
            </div>
          ) : profile.data?.id ? (
            <CompanyCompatibilitySection companyId={company.id} userId={profile.data.id} />
          ) : null}
        </TabsContent>

        <TabsContent value="positions" className="mt-0 space-y-4 focus-visible:outline-none">
          <section className="rounded-2xl border bg-card shadow-soft">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b p-5">
              <div>
                <h2 className="font-bold">Open positions</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {companyJobs.data?.total ?? data.open_positions} active company listings
                </p>
              </div>
              {jobsSkill && (
                <button
                  type="button"
                  onClick={() => {
                    setJobsSkill("");
                    setJobPage(1);
                  }}
                  className="text-sm font-medium text-primary hover:underline"
                >
                  Clear skill filter: {jobsSkill}
                </button>
              )}
            </div>
            <div className="flex flex-col gap-2 border-b p-4 sm:flex-row">
              <label className="relative min-w-0 flex-1">
                <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={jobSearch}
                  onChange={(event) => {
                    setJobSearch(event.target.value);
                    setJobPage(1);
                  }}
                  placeholder="Search job titles and descriptions"
                  aria-label="Search company jobs"
                  className="h-9 w-full rounded-lg border bg-background pl-9 pr-3 text-sm"
                />
              </label>
              <select
                aria-label="Filter jobs by department"
                value={jobDepartment}
                onChange={(event) => {
                  setJobDepartment(event.target.value);
                  setJobPage(1);
                }}
                className="h-9 rounded-lg border bg-background px-3 text-sm sm:w-56"
              >
                <option value="">All departments</option>
                {departmentOptions.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </div>
            {companyJobs.isPending ? (
              <div className="space-y-3 p-5">
                <Skeleton className="h-14" />
                <Skeleton className="h-14" />
                <Skeleton className="h-14" />
              </div>
            ) : companyJobs.isError ? (
              <div className="p-6 text-sm text-destructive">
                Could not load company jobs.{" "}
                <button type="button" onClick={() => companyJobs.refetch()} className="underline">
                  Try again
                </button>
              </div>
            ) : positionItems.length ? (
              <JobRows items={positionItems} />
            ) : (
              <div className="p-9 text-center">
                <Briefcase className="mx-auto size-6 text-muted-foreground" />
                <p className="mt-2 font-medium">No open positions match these filters</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Try another search or clear the department filter.
                </p>
              </div>
            )}
            {companyJobs.data && companyJobs.data.total > 0 && (
              <div className="border-t px-4 py-3">
                <AdminPagination
                  total={companyJobs.data.total}
                  page={jobPage - 1}
                  pageSize={JOBS_PER_PAGE}
                  itemLabel="jobs"
                  onPageChange={(next) => setJobPage(next + 1)}
                  hideNavigationWhenSinglePage
                />
              </div>
            )}
          </section>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function JobRows({ items }: { items: LiveJob[] }) {
  return (
    <ul className="divide-y">
      {items.map((job) => {
        const catalogJob = toCatalogJob(job);
        return (
          <li
            key={job.id}
            className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
          >
            <div className="min-w-0 flex-1">
              <Link
                to="/jobs/$jobId"
                params={{ jobId: catalogJob.id }}
                className="font-medium hover:text-primary"
              >
                {catalogJob.title}
              </Link>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                {catalogJob.location !== "Not specified" && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="size-3" />
                    {catalogJob.location}
                  </span>
                )}
                {job.work_mode && job.work_mode !== "Not specified" && <span>{job.work_mode}</span>}
                <span>{job.posted_at_known ? catalogJob.posted : "Posting date unavailable"}</span>
              </p>
            </div>
            <a
              href={job.apply_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary hover:underline"
            >
              Apply <ExternalLink className="size-3.5" />
            </a>
          </li>
        );
      })}
    </ul>
  );
}
