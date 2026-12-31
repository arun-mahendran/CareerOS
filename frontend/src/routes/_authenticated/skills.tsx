import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError, isMaintenanceRejection } from "@/services/api";
import { BookOpen, Briefcase, Check, ChevronDown, ClipboardCheck, ExternalLink, Info, LoaderCircle, LockKeyhole, Map as MapIcon, Plus, Search, Sparkles, Target } from "lucide-react";
import { CompanyMark } from "@/components/brand";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { profileQuery, useProfileUpdate } from "@/lib/user-data";
import { toCatalogJob } from "@/lib/job-catalog";
import { subscriptionStatusQuery } from "@/lib/subscription";
import { companyDirectory, jobs, USE_API, type LiveJob } from "@/services/backend";
import { api as apiClient } from "@/services/api";
import { TARGET_ROLE_NAMES, findRoadmap } from "@/lib/roadmap/catalog";
import { addPrioritySkills, roadmapPrefsQuery } from "@/lib/roadmap/service";
import {
  CATEGORY_ORDER, LEVELS, SOURCE_LABEL, STATUS_LABEL, analyze, hasLimitedJobCoverage, levelName, readiness, requirementsFor, saveSkillLevels, targetLevelFromPercentage, userSkillsQuery,
  type Analyzed, type Status,
} from "@/lib/skills/model";
import { cn } from "@/lib/utils";

type Search = { job?: string };

export const Route = createFileRoute("/_authenticated/skills")({
  validateSearch: (s: Record<string, unknown>): Search => (typeof s["job"] === "string" ? { job: s["job"] } : {}),
  head: () => ({
    meta: [
      { title: "Skill Gap Analysis — CareerOS" },
      { name: "description", content: "Identify skill gaps and focus on what matters for your next role." },
      { property: "og:title", content: "Skill gap analysis — CareerOS" },
      { property: "og:description", content: "Identify skill gaps and focus on what matters for your next role." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }],
  }),
  component: Skills,
});

const btn = "inline-flex items-center gap-1.5 rounded-lg border bg-card px-3 py-1.5 text-sm font-medium transition hover:bg-muted disabled:opacity-50";
const btnPrimary = "inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-50";
const JOB_PICKER_PAGE_SIZE = 12;

function useDebounced<T>(value: T, delay = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

const TONE: Record<Status, { text: string; bg: string }> = {
  on_target: { text: "text-success", bg: "bg-success/10" },
  improve: { text: "text-warning", bg: "bg-warning/15" },
  missing: { text: "text-destructive", bg: "bg-destructive/10" },
  skill_present: { text: "text-primary", bg: "bg-primary/10" },
  not_assessed: { text: "text-muted-foreground", bg: "bg-muted" },
};

function Skills() {
  const qc = useQueryClient();
  const nav = useNavigate({ from: "/skills" });
  const { job: jobId } = Route.useSearch();
  const profile = useQuery(profileQuery);
  const skillsQ = useQuery(userSkillsQuery);
  const prefsQ = useQuery(roadmapPrefsQuery);
  const subscription = useQuery({ ...subscriptionStatusQuery, enabled: USE_API });
  const [openSkill, setOpenSkill] = useState<string | null>(null);
  const [assessOpen, setAssessOpen] = useState(false);
  const [roleOpen, setRoleOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [jobPickerOpen, setJobPickerOpen] = useState(false);
  const [jobSearch, setJobSearch] = useState("");
  const debouncedJobSearch = useDebounced(jobSearch.trim());
  const [skillFilter, setSkillFilter] = useState<"all" | Status>("all");
  const [skillSearch, setSkillSearch] = useState("");

  const rm = findRoadmap(profile.data?.target_role);
  const selectedJobQuery = useQuery({
    queryKey: ["skill-job-details", jobId],
    queryFn: () => jobs.get(jobId!),
    enabled: Boolean(USE_API && jobId),
    staleTime: 60_000,
  });
  const companyDirectoryQuery = useQuery({
    queryKey: ["skill-company-directory"],
    queryFn: companyDirectory.list,
    enabled: Boolean(USE_API && (jobId || jobPickerOpen)),
    staleTime: 5 * 60_000,
  });
  const canSearchJobs = !debouncedJobSearch || debouncedJobSearch.length >= 2;
  const jobSearchQuery = useQuery({
    queryKey: ["skill-job-picker", debouncedJobSearch],
    queryFn: () => jobs.list({ q: debouncedJobSearch || undefined, page: 1, page_size: JOB_PICKER_PAGE_SIZE, sort: "newest" }),
    enabled: Boolean(USE_API && jobPickerOpen && canSearchJobs),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
  const searchResultsAreCurrent = jobSearch.trim() === debouncedJobSearch;
  const selectedJobLive = selectedJobQuery.data ?? null;
  const job = useMemo(() => selectedJobLive ? toCatalogJob(selectedJobLive) : null, [selectedJobLive]);
  const selectedCompany = job ? companyDirectoryQuery.data?.find((company) => company.id === job.companyId) : null;
  const premium = USE_API && !subscription.isFetching && !subscription.isError
    && subscription.data?.plan === "PREMIUM"
    && Boolean(subscription.data.current_period_end && Date.parse(subscription.data.current_period_end) > Date.now());
  const mode = jobId ? "job" : "role";
  const protectedAnalysis = useQuery({
    queryKey: ["protected-job-skill-analysis", jobId, job?.requirementsVersion],
    queryFn: () => apiClient.skillGaps.analyze({ target_type: "JOB", job_id: jobId!, use_ai_actions: false }),
    enabled: Boolean(USE_API && premium && jobId && job),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const { reqs: roleReqs, source } = requirementsFor(rm?.role, null);
  const serverJobReqs = useMemo(() => {
    if (!protectedAnalysis.data) return [];
    const result = protectedAnalysis.data as { strong?: { skill: string; category?: string; required_level: number | null; importance: string }[]; partial?: { skill: string; category?: string; required_level: number | null; importance: string }[]; missing?: { skill: string; category?: string; required_level: number | null; importance: string }[] };
    return [...(result.strong ?? []), ...(result.partial ?? []), ...(result.missing ?? [])].map((item) => ({
      skill: item.skill,
      ...(item.category !== undefined ? { category: item.category } : {}),
      level: targetLevelFromPercentage(item.required_level),
      importance: item.importance.toUpperCase() === "PREFERRED" ? "Preferred" as const : item.importance.toUpperCase() === "REQUIRED" ? "Required" as const : "Unspecified" as const,
    }));
  }, [protectedAnalysis.data]);
  const reqs = mode === "job" ? serverJobReqs : roleReqs;
  const computedItems = useMemo(() => analyze(reqs, skillsQ.data ?? [], rm?.role, mode), [reqs, skillsQ.data, rm?.role, mode]);
  const items = mode === "job" && (!premium || !protectedAnalysis.data) ? [] : computedItems;
  const resultAvailable = mode === "role" || Boolean(job && premium && protectedAnalysis.data && reqs.length);
  const knownTargetItems = mode === "role" ? items : items.filter((item) => item.level !== null);
  const score = readiness(mode === "role" ? items : knownTargetItems);
  const skillsPresent = items.filter((item) => item.current !== undefined && item.current > 0).length;
  const limitedJobCoverage = mode === "job" && hasLimitedJobCoverage(items);
  const focus = items.filter((i) => i.priority > 0).sort((a, b) => b.priority - a.priority).slice(0, 3);
  const inRoadmap = new Set((prefsQ.data?.priority_skills ?? []).map((s) => s.toLowerCase()));
  const lastRoleAssessment = mode === "role"
    ? items.reduce<string | null>((latest, item) => item.current !== undefined && item.updatedAt && (!latest || item.updatedAt > latest) ? item.updatedAt : latest, null)
    : null;

  const add = useMutation({
    mutationFn: (skills: string[]) => addPrioritySkills(skills),
    onSuccess: (added) => {
      qc.invalidateQueries({ queryKey: ["roadmap_prefs"] });
      toast.success(added.length ? `Added ${added.join(", ")} to your roadmap priorities` : "Already prioritised in your roadmap");
    },
    onError: (error) => { if (!isMaintenanceRejection(error)) toast.error("Couldn't update your roadmap. Please try again."); },
  });

  useEffect(() => setSkillFilter("all"), [jobId, mode]);

  const openJobPicker = () => {
    setJobSearch("");
    setJobPickerOpen(true);
  };
  const selectJob = async (selected: Pick<LiveJob, "id">) => {
    try {
      const details = await jobs.get(selected.id);
      qc.setQueryData(["skill-job-details", selected.id], details);
      setJobPickerOpen(false);
      setJobSearch("");
      await nav({ search: { job: selected.id } });
    } catch {
      toast.error("Couldn't load this job. Please try again.");
    }
  };

  if (profile.isLoading || skillsQ.isLoading) {
    return <div className="space-y-6"><Skeleton className="h-20 w-2/3" /><div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div><Skeleton className="h-64" /></div>;
  }
  if (skillsQ.isError) {
    return <div className="rounded-2xl border bg-card p-10 text-center shadow-soft"><p className="font-medium">We couldn't load your skills.</p><button className={cn(btn, "mt-4")} onClick={() => skillsQ.refetch()}>Retry</button></div>;
  }

  const count = (s: Status) => items.filter((i) => i.status === s).length;
  const filteredItems = items.filter((i) => (skillFilter === "all" || i.status === skillFilter)
    && i.skill.toLowerCase().includes(skillSearch.trim().toLowerCase()));
  const knownCategories = new Set<string>(CATEGORY_ORDER);
  const visibleCats = [
    ...CATEGORY_ORDER.filter((category) => filteredItems.some((item) => item.category === category)),
    ...Array.from(new Set(filteredItems.map((item) => item.category))).filter((category) => !knownCategories.has(category)),
  ];
  const open = items.find((i) => i.skill === openSkill) ?? null;
  const unassessed = count("not_assessed");
  const roleRequiredSkills = items.filter((item) => item.importance === "Required");
  const rolePreferredSkills = items.filter((item) => item.importance === "Preferred");
  const allStatusFilters: Status[] = ["on_target", "improve", "missing", "skill_present", "not_assessed"];
  const statusFilters = allStatusFilters.filter((status) => count(status) > 0);

  return (
    <>
      {/* Header */}
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4 animate-rise">
        <div>
          <p className="eyebrow">Career intelligence</p>
          <h1 className="mt-2 text-2xl font-bold md:text-3xl">Skill Gap Analysis</h1>
          <p className="mt-2 max-w-xl text-sm text-muted-foreground">Identify skill gaps and focus on what matters for your next role.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={btn} onClick={() => setRoleOpen(true)}><Target className="size-3.5" /> Change target role</button>
          {rm && <button className={btn} onClick={() => setAssessOpen(true)}><ClipboardCheck className="size-3.5" /> Reassess skills</button>}
          <Link to="/roadmap" className={btnPrimary}><MapIcon className="size-3.5" /> Build my roadmap</Link>
        </div>
      </div>

      {mode === "role" && !rm ? (
        <div className="rounded-2xl border bg-card p-10 text-center shadow-soft">
          <Target className="mx-auto size-8 text-primary" />
          <h2 className="mt-3 text-lg font-semibold">Choose a target role to analyze your skills.</h2>
          <button className={cn(btnPrimary, "mt-5")} onClick={() => setRoleOpen(true)}>Choose target role</button>
        </div>
      ) : (
        <>
          <section className="mb-4 grid gap-3 sm:grid-cols-2" aria-label="Analysis mode">
            <button onClick={() => nav({ search: {} })} aria-pressed={mode === "role"}
              className={cn("flex h-full items-center gap-3 rounded-xl border p-3 text-left shadow-soft transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:p-3.5", mode === "role" ? "border-primary bg-primary/5 ring-1 ring-primary/20" : "bg-card hover:border-primary/40")}>
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Target className="size-5" /></div>
              <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">General Role Analysis</h2><span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold">FREE</span></div><p className="mt-0.5 text-xs text-muted-foreground">Compare against your target role.</p></div>
              {mode === "role" && <Check className="size-4 shrink-0 text-primary" />}
            </button>
            <button onClick={() => premium ? (job ? nav({ search: { job: job.id } }) : openJobPicker()) : setUpgradeOpen(true)}
              aria-pressed={mode === "job"} aria-label="Job-Specific Analysis, Premium" className={cn("flex h-full items-center gap-3 rounded-xl border p-3 text-left shadow-soft transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:p-3.5", mode === "job" ? "border-primary bg-primary/5 ring-1 ring-primary/20" : "border-primary/20 bg-primary/[0.025] hover:border-primary/50")}>
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Briefcase className="size-5" /></div>
              <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">Job-Specific Analysis</h2><span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-amber-300/70 bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-amber-800 dark:border-amber-400/30 dark:bg-amber-400/15 dark:text-amber-300"><Sparkles className="size-2.5" />PREMIUM</span></div><p className="mt-0.5 text-xs text-muted-foreground">Compare against one employer listing.</p></div>
              {!premium ? <LockKeyhole className="size-4 shrink-0 text-muted-foreground" /> : mode === "job" && <Check className="size-4 shrink-0 text-primary" />}
            </button>
          </section>

          {mode === "job" && <section className="mb-4 rounded-xl border bg-card p-3 shadow-soft sm:p-4" aria-label="Selected job">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <CompanyMark name={job?.company ?? selectedJobLive?.company ?? "Company"} {...(selectedCompany?.logo_url ? { logo: selectedCompany.logo_url } : {})} />
                <div className="min-w-0">
                  <h2 className="truncate font-semibold">{job?.title ?? (selectedJobQuery.isLoading ? "Loading selected job…" : selectedJobQuery.isError ? "Selected job unavailable" : "Choose a job to analyze")}</h2>
                  <p className="truncate text-xs text-muted-foreground">{job ? [job.company, job.location !== "Not specified" ? job.location : null, job.employmentType].filter(Boolean).join(" · ") : selectedJobQuery.isError ? "This listing may no longer be available." : "Search and select an employer listing."}</p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {job && <Link to="/jobs/$jobId" params={{ jobId: job.id }} className={cn(btn, "h-9 px-3 text-xs")}><ExternalLink className="size-3.5" /> View job</Link>}
                <button className={cn(btn, "h-9 px-3 text-xs")} onClick={openJobPicker}><Search className="size-3.5" /> Change job</button>
              </div>
            </div>
          </section>}

          {!resultAvailable ? (
            <div className="mb-4 rounded-xl border bg-card p-4 shadow-soft" role="status">
              {!premium ? <><p className="font-semibold">{subscription.isFetching ? "Verifying Premium access…" : subscription.isError ? "Premium access could not be verified" : "Premium access required"}</p><p className="mt-1 text-sm text-muted-foreground">{subscription.isFetching ? "Job analysis remains locked until your entitlement is confirmed." : "Verify or upgrade your plan to analyze job requirements."}</p>{!subscription.isFetching && <button className={cn(btnPrimary, "mt-3")} onClick={() => setUpgradeOpen(true)}>Explore Premium</button>}{subscription.isError && <button className={cn(btn, "ml-2 mt-3")} onClick={() => subscription.refetch()}>Retry verification</button>}</>
                : !job ? <><p className="font-semibold">{selectedJobQuery.isLoading ? "Loading selected listing…" : selectedJobQuery.isError ? "Selected listing unavailable" : "Choose a job to analyze"}</p><p className="mt-1 text-sm text-muted-foreground">{selectedJobQuery.isError ? "This job may no longer be active. Choose another listing to continue." : "Search for the employer listing you want to compare with your skill profile."}</p><button className={cn(btnPrimary, "mt-3")} onClick={openJobPicker}>Choose a job</button></>
                : protectedAnalysis.isLoading ? <><p className="font-semibold">Checking this listing’s requirements…</p><p className="mt-1 text-sm text-muted-foreground">The selected job details stay visible above while we prepare the analysis.</p></>
                : protectedAnalysis.isError && protectedAnalysis.error instanceof ApiError && protectedAnalysis.error.status === 422 ? <><p className="font-semibold">Insufficient job information</p><p className="mt-1 text-sm text-muted-foreground">This listing does not provide enough identifiable skill requirements for a reliable comparison. Choose another listing to continue.</p></>
                : protectedAnalysis.isError ? <><p className="font-semibold">We couldn’t analyze this job.</p><p className="mt-1 text-sm text-muted-foreground">The listing may no longer be available or Premium access may have expired.</p><button className={cn(btn, "mt-3")} onClick={() => protectedAnalysis.refetch()}>Retry analysis</button></>
                : <><p className="font-semibold">Insufficient job information</p><p className="mt-1 text-sm text-muted-foreground">No reliable skill requirements were identified in this listing. Choose another job to continue.</p></>}
            </div>
          ) : (
          <>
          {/* Summary */}
          <section className="mb-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4 animate-rise" aria-label="Analysis metrics">
            {mode === "role" ? <>
              <SummaryCard label="Target role alignment" value={score === null ? "—" : `${score}%`} hint={score === null ? "Rate skills with a known target to compare." : "Weighted fit indicator, not a hiring prediction."} progress={score} />
              <SummaryCard label="On target" value={`${count("on_target")}`} hint={`of ${items.length} role requirements`} tone="text-success" />
              <SummaryCard label="Needs improvement" value={`${count("improve")}`} hint="Below the role profile target." tone="text-warning" />
              <SummaryCard label="Missing" value={`${count("missing")}`} hint={unassessed ? `${unassessed} more not assessed.` : "Not demonstrated in your profile."} tone="text-destructive" />
            </> : <>
              <SummaryCard label="Skills identified" value={`${items.length}`} hint="Extracted requirements." />
              <SummaryCard label="Skills matched" value={`${skillsPresent}`} hint="Present in your profile." tone="text-success" />
              <SummaryCard label="Missing skills" value={`${count("missing")}`} hint="Confirmed skill gaps." tone="text-destructive" />
              <SummaryCard label="Not assessed" value={`${unassessed}`} hint="Skills awaiting assessment." tone="text-warning" />
            </>}
          </section>

          {limitedJobCoverage && <aside className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-sm text-foreground" role="note">
            <Info className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" />
            <div><p className="font-semibold">Limited analysis coverage</p><p className="mt-0.5 text-xs text-muted-foreground">Only a limited number of skill requirements could be identified from this listing. This result may not reflect the employer’s complete requirements.</p></div>
          </aside>}

          {(mode === "role" ? score === null : unassessed > 0) && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4">
              <div>
                <p className="text-sm font-semibold">Set up your skill profile</p>
                <p className="text-sm text-muted-foreground">Rate the {mode === "job" ? "identified job skills" : "role skills"} you have not assessed yet. You can update your profile anytime.</p>
              </div>
              <button className={btnPrimary} onClick={() => setAssessOpen(true)}>Rate my skills</button>
            </div>
          )}

          {/* Target panel */}
          {mode === "role" && <section className="mb-5 rounded-xl border bg-card p-4 shadow-soft" aria-label="Role requirements summary">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Selected career role</p>
                <h2 className="mt-0.5 truncate text-xl font-semibold">{rm?.role}</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">Requirements source: {source}</p>
              </div>
              <div className="grid w-full grid-cols-2 gap-3 sm:w-auto sm:gap-5">
                <RoleMetric label="Skill requirements" value={items.length} />
                <RoleMetric label="Last skill assessment" value={lastRoleAssessment ? new Date(lastRoleAssessment).toLocaleDateString() : "Not yet"} />
              </div>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <RoleSkillGroup label="Required skills" skills={roleRequiredSkills} tone="required" />
              <RoleSkillGroup label="Preferred skills" skills={rolePreferredSkills} tone="preferred" />
            </div>
          </section>}

          {/* Focus */}
          <section className="mb-5">
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-[22px] font-bold leading-tight">Skills to focus on</h2>
                <p className="text-xs text-muted-foreground">Prioritized by importance, gap size, and roadmap prerequisites.</p>
              </div>
              {focus.length > 0 && (
                <button className={cn(btn, "text-xs")} disabled={add.isPending} onClick={() => add.mutate(focus.map((f) => f.skill))}><Plus className="size-3.5" /> Add these to roadmap</button>
              )}
            </div>
            {focus.length ? (
              <div className="grid gap-3 md:grid-cols-3">
                {focus.map((f, idx) => (
                  <article key={f.skill} className="flex flex-col rounded-xl border bg-card p-3.5 shadow-soft transition hover:border-primary/30">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold tracking-widest text-muted-foreground">PRIORITY {idx + 1}</span>
                      <StatusPill s={f.status} />
                    </div>
                    <h3 className="mt-2 text-base font-semibold">{f.skill}</h3>
                    <p className="mt-1 text-xs text-muted-foreground">Current: {f.current !== undefined ? levelName(f.current) : "Not assessed"}{f.level === null ? " · Proficiency target not specified" : ` · Target: ${levelName(f.level)}`}{f.hours ? ` · ~${f.hours}h estimated` : ""}</p>
                    <p className="mt-2 text-sm"><span className="text-muted-foreground">Why it matters: </span>{f.reason}</p>
                    {f.prereqSkills.length > 0 && <p className="mt-1 text-xs text-muted-foreground">Builds on: {f.prereqSkills.join(", ")}</p>}
                    <p className="mt-2 text-sm"><span className="text-muted-foreground">Next step: </span>{f.action}</p>
                    <div className="mt-auto flex flex-wrap gap-2 pt-4">
                      <button className={cn(btn, "text-xs")} onClick={() => setOpenSkill(f.skill)}>View learning plan</button>
                      <AddBtn skill={f.skill} added={inRoadmap.has(f.skill.toLowerCase())} busy={add.isPending} onAdd={() => add.mutate([f.skill])} />
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border bg-card p-4 text-sm text-muted-foreground shadow-soft">
                {unassessed === items.length ? "Rate your skills to see which gaps to focus on first."
                  : mode === "job" && limitedJobCoverage ? "No open gaps among the few requirements identified. This listing may include additional requirements, so this result does not establish job readiness."
                    : mode === "job" && unassessed > 0 ? "No gaps among rated requirements. Assess the remaining skills to complete this comparison."
                      : mode === "job" && items.some((item) => item.level === null) ? "The identified skills are present in your profile. The listing does not state proficiency targets, so this does not confirm job readiness."
                        : mode === "job" ? "No gaps among the requirements identified in this listing. This comparison is informational, not a hiring prediction."
                          : unassessed > 0 ? "No gaps among your rated role skills. Assess the remaining skills to complete this comparison."
                            : "No gaps for this role profile. Keep your skill evidence current and continue your roadmap."}
              </div>
            )}
          </section>

          {/* Skill breakdown */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[22px] font-bold leading-tight">Skill breakdown</h2>
                <p className="text-xs text-muted-foreground">Review proficiency, requirement and status for each skill.</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap gap-1 rounded-lg border bg-card p-1" aria-label="Filter skills by status">
                <button aria-pressed={skillFilter === "all"} onClick={() => setSkillFilter("all")} className={cn("rounded-md px-2.5 py-1.5 text-xs font-medium", skillFilter === "all" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>All ({items.length})</button>
                {statusFilters.map((filter) => <button key={filter} aria-pressed={skillFilter === filter} onClick={() => setSkillFilter(filter)} className={cn("rounded-md px-2.5 py-1.5 text-xs font-medium", skillFilter === filter ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>{STATUS_LABEL[filter]} ({count(filter)})</button>)}
              </div>
              <label className="relative ml-auto block w-full sm:w-64"><Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" /><input value={skillSearch} onChange={(e) => setSkillSearch(e.target.value)} placeholder="Search skills" aria-label="Search skills" className="h-9 w-full rounded-lg border bg-card pl-9 pr-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" /></label>
            </div>
            <div className="overflow-x-auto rounded-xl border bg-card shadow-soft">
              {filteredItems.length ? <table className="w-full min-w-[760px] table-fixed border-separate border-spacing-0 text-left text-sm">
                <colgroup><col className="w-[19%]" /><col className="w-[15%]" /><col className="w-[15%]" /><col className="w-[15%]" /><col className="w-[16%]" /><col className="w-[20%]" /></colgroup>
                <thead className="bg-surface text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  <tr className="border-b">
                    {["Skill", "Category", "Current proficiency", "Target proficiency", "Requirement", "Status"].map((heading) => <th key={heading} scope="col" className="px-3 py-2.5 font-medium sm:px-4">{heading}</th>)}
                  </tr>
                </thead>
                {visibleCats.map((category, index) => {
                  const rows = filteredItems.filter((item) => item.category === category);
                  const isCollapsed = collapsed[category] ?? false;
                  return <tbody key={category}>
                    {index > 0 && <tr aria-hidden="true"><td colSpan={6} className="h-3.5 border-0 p-0" /></tr>}
                    <tr>
                      <th colSpan={6} scope="rowgroup" className={cn("rounded-t-xl border-x border-t bg-card p-0 text-left", isCollapsed && "rounded-b-xl border-b")}>
                        <button type="button" onClick={() => setCollapsed((current) => ({ ...current, [category]: !isCollapsed }))} aria-expanded={!isCollapsed} className={cn("flex w-full items-center justify-between gap-3 px-3 py-2.5 text-xs font-semibold transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-4", isCollapsed ? "rounded-xl" : "rounded-t-xl")}>
                          <span className="text-base font-semibold">{category}<span className="ml-2 text-xs font-normal text-muted-foreground">{rows.length} skill{rows.length === 1 ? "" : "s"}</span></span>
                          <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", !isCollapsed && "rotate-180")} />
                        </button>
                      </th>
                    </tr>
                    {!isCollapsed && rows.map((item, rowIndex) => <SkillTableRow key={item.skill} item={item} first={rowIndex === 0} last={rowIndex === rows.length - 1} onOpen={() => setOpenSkill(item.skill)} />)}
                  </tbody>;
                })}
              </table> : <div className="p-6 text-center text-sm text-muted-foreground">No skills match this filter. Try another status or search term.</div>}
            </div>
          </section>

          <p className="mt-4 flex items-start gap-2 text-xs text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0" />
            {mode === "role" ? "Role alignment compares your proficiency with the role profile targets, weighted by importance. It describes skill fit only and does not predict interviews or offers."
              : knownTargetItems.length ? "Matched counts skills present in your profile. Individual rows compare proficiency where the listing states a target; a skill match does not imply sufficient proficiency or full job readiness."
                : "Matched counts skills present in your profile. The listing does not specify proficiency targets, and extracted requirements may not represent the employer’s full expectations."}
          </p>
          </>
          )}
        </>
      )}

      <SkillSheet r={open} onClose={() => setOpenSkill(null)} added={!!open && inRoadmap.has(open.skill.toLowerCase())} busy={add.isPending}
        onAdd={() => open && add.mutate([open.skill])} />
      <AssessDialog open={assessOpen} onOpenChange={setAssessOpen} items={items} />
      <RoleDialog key={rm?.role} open={roleOpen} onOpenChange={setRoleOpen} current={rm?.role ?? null} onDone={() => nav({ search: {} })} />
      <Dialog open={upgradeOpen} onOpenChange={setUpgradeOpen}>
        <DialogContent><DialogHeader><DialogTitle>Unlock Job-Specific Analysis</DialogTitle><DialogDescription>Compare your assessed skills with requirements from a selected job using active Premium access.</DialogDescription></DialogHeader><DialogFooter><button className={btn} onClick={() => setUpgradeOpen(false)}>Maybe later</button><button className={btnPrimary} onClick={() => nav({ to: "/premium" })}><Sparkles className="size-4" /> Explore Premium</button></DialogFooter></DialogContent>
      </Dialog>
      <Dialog open={jobPickerOpen} onOpenChange={(isOpen) => { setJobPickerOpen(isOpen); if (!isOpen) setJobSearch(""); }}>
        <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-xl">
          <div className="border-b p-4 pr-12"><DialogHeader><DialogTitle>Select a job</DialogTitle><DialogDescription>Search active listings by job title, company, or location.</DialogDescription></DialogHeader></div>
          <Command shouldFilter={false} className="min-h-0">
            <CommandInput aria-label="Search job listings" placeholder="Search jobs…" value={jobSearch} onValueChange={setJobSearch} />
            <CommandList className="max-h-[min(60vh,420px)] p-1">
              {!USE_API ? <CommandEmpty>Job listings are unavailable in this environment.</CommandEmpty>
                : !canSearchJobs ? <CommandEmpty>Enter at least 2 characters to search.</CommandEmpty>
                  : !searchResultsAreCurrent || jobSearchQuery.isFetching ? <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" /> Searching listings…</div>
                    : jobSearchQuery.isError ? <div className="px-4 py-8 text-center text-sm" role="alert"><p className="text-muted-foreground">Job listings could not be loaded.</p><button className={cn(btn, "mt-3")} onClick={() => jobSearchQuery.refetch()}>Retry search</button></div>
                      : <>
                        <CommandEmpty>No listings match this search. Try a different title, company, or location.</CommandEmpty>
                        {jobSearchQuery.data?.items.map((item) => {
                          const company = companyDirectoryQuery.data?.find((entry) => entry.id === item.company_id);
                          return <CommandItem key={item.id} value={`${item.title} ${item.company} ${item.location}`} onSelect={() => void selectJob(item)} className="cursor-pointer gap-3 rounded-lg px-3 py-2.5">
                            <CompanyMark name={item.company} {...(company?.logo_url ? { logo: company.logo_url } : {})} />
                            <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{item.title}</span><span className="block truncate text-xs text-muted-foreground">{[item.company, item.location !== "Not specified" ? item.location : null].filter(Boolean).join(" · ")}</span></span>
                            {jobId === item.id && <Check className="size-4 shrink-0 text-primary" />}
                          </CommandItem>;
                        })}
                        {(jobSearchQuery.data?.total ?? 0) > JOB_PICKER_PAGE_SIZE && <p className="border-t px-3 py-2 text-center text-[11px] text-muted-foreground">Showing {JOB_PICKER_PAGE_SIZE} of {jobSearchQuery.data?.total} results. Refine your search to narrow the list.</p>}
                      </>}
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  );
}

function SummaryCard({ label, value, hint, tone, progress }: { label: string; value: string; hint: string; tone?: string; progress?: number | null }) {
  return (
    <div className="flex min-h-28 flex-col rounded-xl border bg-card p-3 shadow-soft sm:p-3.5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("mt-1 font-display text-2xl font-bold tabular-nums", tone)}>{value}</p>
      <p className="mt-auto pt-1 text-[11px] leading-4 text-muted-foreground">{hint}</p>
      {progress !== undefined && progress !== null && <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Target role alignment" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><div className="h-full rounded-full bg-primary transition-[width] motion-reduce:transition-none" style={{ width: `${progress}%` }} /></div>}
    </div>
  );
}

function RoleMetric({ label, value }: { label: string; value: string | number }) {
  return <div className="min-w-0"><p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p><p className="mt-0.5 truncate text-sm font-semibold tabular-nums">{value}</p></div>;
}

function RoleSkillGroup({ label, skills, tone }: { label: string; skills: Analyzed[]; tone: "required" | "preferred" }) {
  return (
    <div className="min-w-0 rounded-lg border bg-background p-3">
      <h3 className="text-sm font-semibold">{label} <span className="tabular-nums text-muted-foreground">({skills.length})</span></h3>
      {skills.length ? <ul className="mt-2 flex flex-wrap gap-1.5">
        {skills.map((item) => <li key={item.skill} className={cn("max-w-full break-words rounded-full border px-2 py-1 text-[11px] leading-tight", tone === "required" ? "border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-400/25 dark:bg-indigo-400/10 dark:text-indigo-300" : "border-border bg-muted text-muted-foreground")}>{item.skill}</li>)}
      </ul> : <p className="mt-2 text-xs text-muted-foreground">No skills configured.</p>}
    </div>
  );
}

function StatusPill({ s }: { s: Status }) {
  return <span className={cn("inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium", TONE[s].bg, TONE[s].text)}>{STATUS_LABEL[s]}</span>;
}

function AddBtn({ added, busy, onAdd }: { skill: string; added: boolean; busy: boolean; onAdd: () => void }) {
  return added
    ? <Link to="/roadmap" className={cn(btn, "text-xs text-primary")}><MapIcon className="size-3.5" /> In roadmap</Link>
    : <button className={cn(btnPrimary, "text-xs")} disabled={busy} onClick={onAdd}><Plus className="size-3.5" /> Add to roadmap</button>;
}

function SkillTableRow({ item, first, last, onOpen }: { item: Analyzed; first: boolean; last: boolean; onOpen: () => void }) {
  const cell = cn("border-b border-border bg-card px-3 py-3 transition-colors group-hover:bg-muted/40 sm:px-4", first && "border-t");
  return (
    <tr className="group">
      <td className={cn(cell, "border-l", last && "rounded-bl-xl")}><button type="button" onClick={onOpen} className="text-left text-sm font-medium hover:text-primary focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{item.skill}</button></td>
      <td className={cn(cell, "text-xs text-muted-foreground")}>{item.category}</td>
      <td className={cn(cell, "text-xs")}>{item.current !== undefined ? levelName(item.current) : <span className="text-muted-foreground">Not assessed</span>}</td>
      <td className={cn(cell, "text-xs")}>{item.level !== null ? levelName(item.level) : <span className="text-muted-foreground">Not specified</span>}</td>
      <td className={cell}><span className={cn("inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-medium", item.importance === "Required" ? "border-primary/20 bg-primary/5 text-primary" : item.importance === "Preferred" ? "border-muted bg-muted text-muted-foreground" : "border-border bg-background text-muted-foreground")}>{item.importance}</span></td>
      <td className={cn(cell, "border-r", last && "rounded-br-xl")}><StatusPill s={item.status} /></td>
    </tr>
  );
}

function SkillSheet({ r, onClose, added, busy, onAdd }: { r: Analyzed | null; onClose: () => void; added: boolean; busy: boolean; onAdd: () => void }) {
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: (level: number) => saveSkillLevels([{ skill: r!.skill, level }]),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["user_skills"] }); toast.success("Skill level saved"); },
    onError: (error) => { if (!isMaintenanceRejection(error)) toast.error("Couldn't save your skill level."); },
  });
  const objectives = r ? Array.from(new Set(r.activities.flatMap((a) => a.objectives))).slice(0, 6) : [];
  const concepts = r ? Array.from(new Set(r.activities.flatMap((a) => a.concepts))).slice(0, 8) : [];
  const task = r?.activities.flatMap((a) => a.practice)[0];
  return (
    <Sheet open={!!r} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        {r && (
          <>
            <SheetHeader>
              <div className="flex items-center gap-2"><StatusPill s={r.status} /><span className="text-xs text-muted-foreground">{r.category}</span></div>
              <SheetTitle className="text-xl">{r.skill}</SheetTitle>
              <SheetDescription>{r.reason}</SheetDescription>
            </SheetHeader>
            <div className="space-y-6 px-4 pb-6 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border p-3">
                  <p className="text-xs text-muted-foreground">Current level</p>
                  <p className="mt-1 font-semibold">{r.current !== undefined ? levelName(r.current) : "Not assessed"}</p>
                  <p className="text-[11px] text-muted-foreground">{r.source ? `${SOURCE_LABEL[r.source]} · ${new Date(r.updatedAt!).toLocaleDateString()}` : "No rating yet"}</p>
                </div>
                <div className="rounded-xl border p-3">
                  <p className="text-xs text-muted-foreground">Target proficiency</p>
                  <p className="mt-1 font-semibold">{levelName(r.level)}</p>
                  <p className="text-[11px] text-muted-foreground">{r.importance}</p>
                </div>
              </div>

              <section>
                <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Assess my skill</h3>
                <div className="flex flex-wrap gap-1.5">
                  {LEVELS.map((l, i) => (
                    <button key={l} disabled={save.isPending} onClick={() => save.mutate(i)}
                      className={cn("rounded-lg border px-2.5 py-1 text-xs transition", r.current === i ? "border-primary bg-primary/10 font-medium text-primary" : "hover:bg-muted")}>{l}</button>
                  ))}
                </div>
                <p className="mt-2 text-[11px] text-muted-foreground">Self-reported. Choose the level you could demonstrate in an interview today.</p>
              </section>

              <section>
                <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{r.status === "skill_present" || r.status === "on_target" ? "Keep building evidence" : "What to close the gap"}</h3>
                <p>{r.status === "skill_present" ? "Your profile lists this skill. The employer did not specify a proficiency target, so this is not a proficiency match." : r.status === "on_target" ? "You meet the listed target. Keep evidence of it on your resume." : r.action}</p>
                {r.hours && (r.status === "missing" || r.status === "improve") && <p className="mt-1 text-xs text-muted-foreground">Estimated effort: ~{r.hours}h across {r.activities.length} roadmap activit{r.activities.length > 1 ? "ies" : "y"} (estimate).</p>}
              </section>

              {objectives.length > 0 && <List title="Learning objectives" items={objectives} />}
              {concepts.length > 0 && <List title="Subtopics" items={concepts} />}
              {r.prereqSkills.length > 0 && <List title="Prerequisites" items={r.prereqSkills} />}
              {task && <List title="Practice task" items={[task]} />}

              <section>
                <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Learning resources</h3>
                {r.resources.length ? (
                  <ul className="space-y-1.5">
                    {r.resources.map((x) => (
                      <li key={x.url}>
                        <a href={x.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 rounded-lg border p-2.5 transition hover:border-primary/30 hover:bg-muted/50">
                          <BookOpen className="size-4 text-primary" />
                          <span className="min-w-0 flex-1"><span className="block truncate font-medium">{x.title}</span><span className="text-xs text-muted-foreground">{x.kind} · {x.provider}</span></span>
                          <ExternalLink className="size-3.5 text-muted-foreground" />
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-xs text-muted-foreground">No learning plan is configured for this skill yet.</p>}
              </section>

              <div className="flex flex-wrap gap-2 border-t pt-4">
                {r.status !== "on_target" && r.status !== "skill_present" && <AddBtn skill={r.skill} added={added} busy={busy} onAdd={onAdd} />}
                <Link to="/roadmap" className={btn}><MapIcon className="size-3.5" /> View roadmap</Link>
              </div>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
      <ul className="space-y-1.5">{items.map((x) => <li key={x} className="flex gap-2"><span className="mt-2 size-1 shrink-0 rounded-full bg-muted-foreground" /><span>{x}</span></li>)}</ul>
    </section>
  );
}

function AssessDialog({ open, onOpenChange, items }: { open: boolean; onOpenChange: (o: boolean) => void; items: Analyzed[] }) {
  const qc = useQueryClient();
  const [vals, setVals] = useState<Record<string, number>>({});
  useEffect(() => {
    if (open) setVals(Object.fromEntries(items.filter((item) => item.current !== undefined).map((item) => [item.skill, item.current!])));
  }, [open, items]);
  const m = useMutation({
    mutationFn: () => saveSkillLevels(Object.entries(vals).map(([skill, level]) => ({ skill, level }))),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["user_skills"] }); toast.success("Skill profile updated"); onOpenChange(false); },
    onError: (error) => { if (!isMaintenanceRejection(error)) toast.error("Couldn't save your skills."); },
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Rate your skills</DialogTitle>
          <DialogDescription>Pick the level you could demonstrate today. These are saved as self-reported and you can change them anytime.</DialogDescription>
        </DialogHeader>
        <div className="divide-y">
          {items.map((i) => (
            <div key={i.skill} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div><p className="text-sm font-medium">{i.skill}</p><p className="text-[11px] text-muted-foreground">{i.level === null ? `Target proficiency not specified · ${i.importance}` : `Target: ${levelName(i.level)} · ${i.importance}`}</p></div>
              <select value={vals[i.skill] ?? ""} onChange={(e) => setVals((v) => ({ ...v, [i.skill]: Number(e.target.value) }))} className="h-8 rounded-lg border bg-card px-2 text-sm">
                <option value="" disabled>Not assessed</option>
                {LEVELS.map((l, n) => <option key={l} value={n}>{l}</option>)}
              </select>
            </div>
          ))}
        </div>
        <DialogFooter>
          <button className={btn} onClick={() => onOpenChange(false)}>Cancel</button>
          <button className={btnPrimary} disabled={m.isPending || !Object.keys(vals).length} onClick={() => m.mutate()}>Save skills</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RoleDialog({ open, onOpenChange, current, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; current: string | null; onDone: () => void }) {
  const [pick, setPick] = useState(current ?? TARGET_ROLE_NAMES[0]!);
  const m = useProfileUpdate({
    onSuccess: (role) => { toast.success(`Target role set to ${role}`); onOpenChange(false); onDone(); },
    onError: (error) => { if (!isMaintenanceRejection(error)) toast.error("Couldn't update your target role."); },
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Change target role</DialogTitle>
          <DialogDescription>Updates your profile and your roadmap. Your skill ratings and roadmap progress are kept.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 sm:grid-cols-2">
          {TARGET_ROLE_NAMES.map((r) => (
            <button key={r} onClick={() => setPick(r)} className={cn("rounded-lg border px-3 py-2 text-left text-sm transition", pick === r ? "border-primary bg-primary/5 font-medium" : "hover:bg-muted")}>{r}</button>
          ))}
        </div>
        <DialogFooter>
          <button className={btn} onClick={() => onOpenChange(false)}>Cancel</button>
          <button className={btnPrimary} disabled={m.isPending || pick === current} onClick={() => m.save({ target_role: pick })}>Save role</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
