import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  FileDown,
  Loader2,
  Settings2,
  Sparkles,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ResumePreview } from "@/components/resume/preview";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { jobCatalogQuery } from "@/lib/job-catalog";
import {
  emptyResume,
  normalize,
  type ResumeData,
  type ResumeStudioChange,
} from "@/lib/resume/model";
import {
  buildResumeVersionHistory,
  nextResumeVersion,
  resumeVersionTitle,
} from "@/lib/resume/versions";
import {
  buildResumeAnalysisPayload,
  jobDescriptionForAnalysis,
  MAX_ANALYSIS_JOB_DESCRIPTION_LENGTH,
  resumeExceedsAnalysisLimit,
} from "@/lib/resume/analysis";
import { createResume, resumesQuery } from "@/lib/resume/service";
import { exportPdf } from "@/lib/resume/export";
import { ApiError, isMaintenanceRejection, retryTransientApiRequest } from "@/services/api";
import { ai, USE_API } from "@/services/backend";
import { subscriptionStatusQuery } from "@/lib/subscription";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/resumes/optimizer/$resumeId")({
  head: () => ({
    meta: [
      { title: "Resume Analysis — CareerOS" },
      {
        name: "description",
        content: "Review grounded resume analysis and create a new optimized resume version.",
      },
    ],
  }),
  component: ResumeOptimizerPage,
});

type Analysis = Extract<Awaited<ReturnType<typeof ai.analyzeResume>>, { ok: true }>;
type Decision = "accepted" | "rejected";
const button =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border bg-card px-3 py-2 text-sm font-medium transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";
const primaryButton =
  "inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";
const input =
  "w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground/70 focus:border-primary/40 focus:ring-2 focus:ring-ring/25";

function ResumeOptimizerPage() {
  const { resumeId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const resumesQueryResult = useQuery(resumesQuery);
  const jobsQuery = useQuery(jobCatalogQuery);
  const subscriptionQuery = useQuery({ ...subscriptionStatusQuery, enabled: USE_API });
  const records = resumesQueryResult.data ?? [];
  const record = records.find((item) => item.id === resumeId);
  const latestAnalysisQuery = useQuery({
    queryKey: ["resume-analysis-latest", resumeId],
    queryFn: () => ai.latestResumeAnalysis(resumeId),
    enabled: USE_API && Boolean(record),
    retry: retryTransientApiRequest,
  });
  const data = useMemo(() => normalize(record?.data, emptyResume()), [record]);
  const sourceId = data.studio?.sourceResumeId ?? record?.id;
  const versions = sourceId ? buildResumeVersionHistory(records, sourceId) : [];
  const nextVersion = nextResumeVersion(versions);
  const currentVersion = versions.find((item) => item.record.id === record?.id)?.version ?? null;
  const currentTitle = record ? resumeVersionTitle(record.title, currentVersion) : "";
  const [jobId, setJobId] = useState(record?.target_job_id ?? "");
  const [jobDescription, setJobDescription] = useState("");
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [analysisCompletedAt, setAnalysisCompletedAt] = useState<string | null>(null);
  const [upgradeDialogOpen, setUpgradeDialogOpen] = useState(false);
  const [decisions, setDecisions] = useState<Record<number, Decision>>({});
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mobileWorkspace, setMobileWorkspace] = useState("analysis");
  const documentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setJobId(record?.target_job_id ?? "");
    setJobDescription("");
    setAnalysis(null);
    setAnalysisCompletedAt(null);
    setDecisions({});
    setDrafts({});
  }, [resumeId, record?.target_job_id]);

  useEffect(() => {
    const saved = latestAnalysisQuery.data?.analysis;
    if (!saved || analysis) return;
    setAnalysis(saved);
    setAnalysisCompletedAt(saved.created_at);
    setDrafts(
      Object.fromEntries(
        saved.suggestions.map((suggestion, index) => [index, suggestion.suggested]),
      ),
    );
  }, [latestAnalysisQuery.data, analysis]);

  useEffect(() => {
    if (!subscriptionQuery.data?.upgrade_required || typeof window === "undefined") return;
    if (window.sessionStorage.getItem("careeros-upgrade-prompt-dismissed") !== "true") {
      setUpgradeDialogOpen(true);
    }
  }, [subscriptionQuery.data?.upgrade_required]);

  useEffect(() => {
    if (!jobId) return;
    const selected = jobsQuery.data?.jobs.find((item) => item.id === jobId);
    if (selected) setJobDescription(jobDescriptionForAnalysis(selected));
  }, [jobId, jobsQuery.data]);

  const analyze = useMutation({
    mutationFn: async () => {
      if (!USE_API)
        throw new Error("AI Resume Intelligence requires a configured FastAPI backend.");
      if (!subscriptionQuery.data?.analysis_allowed)
        throw new Error("Your free resume analyses are used. Upgrade to Premium to continue.");
      const selectedJob = jobsQuery.data?.jobs.find((item) => item.id === jobId);
      const { payload, resume } = buildResumeAnalysisPayload(
        data,
        selectedJob?.title ?? record?.target_role ?? data.personal.title,
        jobDescription,
      );
      if (resumeExceedsAnalysisLimit(resume))
        throw new Error(
          "This resume is too large to analyze. Shorten some descriptions and try again.",
        );
      const result = await ai.analyzeResume({
        ...payload,
        resume_id: record?.id,
        request_id: crypto.randomUUID(),
      });
      if (!result.ok) throw new Error(result.error);
      return result;
    },
    onSuccess: async (result) => {
      setSettingsOpen(false);
      setAnalysis(result);
      setAnalysisCompletedAt(result.created_at);
      setDecisions({});
      setDrafts(
        Object.fromEntries(
          result.suggestions.map((suggestion, index) => [index, suggestion.suggested]),
        ),
      );
      queryClient.setQueryData(["resume-analysis-latest", resumeId], { analysis: result });
      await subscriptionQuery.refetch();
    },
    onError: (error) => {
      if (isMaintenanceRejection(error)) return;
      if (error instanceof ApiError && error.status === 402) void subscriptionQuery.refetch();
      toast.error(analysisErrorMessage(error));
    },
  });

  const saveVersion = useMutation({
    mutationFn: async () => {
      if (!record || !analysis) throw new Error("Run an analysis before saving a version.");
      const accepted = analysis.suggestions.flatMap((suggestion, index) => {
        const revised = drafts[index]?.trim();
        return decisions[index] === "accepted" && suggestion.original.trim() && revised
          ? [{ ...suggestion, suggested: revised }]
          : [];
      });
      if (!accepted.length)
        throw new Error("Accept at least one suggestion before saving a new version.");
      const changes: ResumeStudioChange[] = accepted.map((suggestion) => ({
        section: suggestion.section,
        original: suggestion.original,
        suggested: suggestion.suggested,
        reason: suggestion.reason,
      }));
      const nextData = accepted.reduce((current, change) => applyChange(current, change), data);
      const version = nextVersion;
      const selectedJob = jobsQuery.data?.jobs.find((item) => item.id === jobId);
      const saved = await createResume({
        title: resumeVersionTitle(selectedJob?.title ?? record.title, version),
        target_role: selectedJob?.title ?? record.target_role,
        template: record.template,
        target_job_id: jobId || record.target_job_id,
        data: {
          ...nextData,
          studio: {
            sourceResumeId: data.studio?.sourceResumeId ?? record.id,
            previousResumeId: record.id,
            version,
            changes,
          },
        },
      });
      return saved;
    },
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: ["resumes"] });
      toast.success("New resume version saved. Your original is unchanged.");
      navigate({ to: "/resumes/optimizer/$resumeId", params: { resumeId: saved.id } });
    },
    onError: (error) => {
      if (!isMaintenanceRejection(error)) toast.error(error instanceof Error ? error.message : "Couldn't save a new resume version.");
    },
  });

  async function downloadPdf() {
    if (!documentRef.current || !record) return;
    try {
      await exportPdf(documentRef.current, record.template, currentTitle);
      toast.message("In the print window, choose “Save as PDF” as the destination.");
    } catch {
      toast.error("Couldn't open the PDF export. Try again.");
    }
  }

  if (resumesQueryResult.isLoading)
    return (
      <div className="space-y-4" role="status" aria-label="Loading resume workspace">
        <Skeleton className="h-28 rounded-xl" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-28 rounded-xl" />
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-[60vh] rounded-xl" />
          <Skeleton className="hidden h-[60vh] rounded-xl lg:block" />
        </div>
      </div>
    );
  if (resumesQueryResult.isError)
    return (
      <div
        role="alert"
        className="rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-sm"
      >
        <AlertCircle className="mr-2 inline size-4 text-destructive" />
        Couldn't load your resumes.{" "}
        <button className="font-medium underline" onClick={() => resumesQueryResult.refetch()}>
          Retry
        </button>
      </div>
    );
  if (!record)
    return (
      <div className="rounded-xl border bg-card p-8 text-center">
        <p className="font-semibold">Resume not found</p>
        <p className="mt-1 text-sm text-muted-foreground">
          This resume may have been removed or belongs to another account.
        </p>
        <button className={cn(button, "mt-4")} onClick={() => navigate({ to: "/resumes" })}>
          <ArrowLeft className="size-4" /> Back to Resume Studio
        </button>
      </div>
    );

  const acceptedCount = Object.values(decisions).filter(
    (decision) => decision === "accepted",
  ).length;
  return (
    <>
      <div className="@container space-y-4">
        <header className="space-y-3">
          <button
            className="inline-flex items-center gap-1.5 rounded text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => navigate({ to: "/resumes" })}
          >
            <ArrowLeft className="size-3.5" /> Back to Resume Studio
          </button>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 basis-64">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold md:text-3xl">Resume Analysis</h1>
                {subscriptionQuery.data?.plan === "PREMIUM" && (
                  <button
                    className="inline-flex items-center gap-0.5 rounded-full border border-amber-300/70 bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-amber-400/30 dark:bg-amber-400/15 dark:text-amber-300"
                    onClick={() => navigate({ to: "/premium" })}
                    aria-label="Premium · Unlimited. Manage plan"
                  >
                    <Sparkles className="size-3" aria-hidden="true" />
                    Premium · Unlimited
                  </button>
                )}
                {subscriptionQuery.data?.plan === "FREE" && (
                  <Badge variant="secondary">
                    {subscriptionQuery.data.remaining_free_credits} free analyses left
                  </Badge>
                )}
              </div>
              <p className="mt-1 break-words text-sm font-medium">{currentTitle}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {record.target_role || data.personal.title || "General resume"} ·{" "}
                {currentVersion === null ? "Original version" : `Version ${currentVersion}`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                className={primaryButton}
                disabled={
                  !USE_API ||
                  analyze.isPending ||
                  subscriptionQuery.isLoading ||
                  subscriptionQuery.isError ||
                  !subscriptionQuery.data?.analysis_allowed
                }
                onClick={() => (analysis ? analyze.mutate() : setSettingsOpen(true))}
              >
                {analyze.isPending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Sparkles className="size-4" />
                )}
                {analyze.isPending ? "Analyzing…" : analysis ? "Re-analyze" : "Analyze resume"}
              </button>
              <button className={button} onClick={downloadPdf}>
                <FileDown className="size-4" /> Download PDF
              </button>
              <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
                <DialogTrigger asChild>
                  <button className={button}>
                    <Settings2 className="size-4" /> Analysis settings
                  </button>
                </DialogTrigger>
                <DialogContent className="max-h-[85dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-xl">
                  <DialogHeader>
                    <DialogTitle>Analysis settings</DialogTitle>
                    <DialogDescription>
                      Choose a target job or add a description for keyword coverage.
                    </DialogDescription>
                  </DialogHeader>
                  <p className="mt-2 text-sm text-muted-foreground">
                    We analyze your saved resume content. Nothing is changed until you accept a
                    suggestion and save a new version.
                  </p>
                  <div className="mt-5 space-y-3">
                    <label className="block text-xs font-medium">
                      Compare against a CareerOS job listing
                      <select
                        value={jobId}
                        onChange={(event) => {
                          const value = event.target.value;
                          setJobId(value);
                          const selected = jobsQuery.data?.jobs.find((item) => item.id === value);
                          if (selected) setJobDescription(jobDescriptionForAnalysis(selected));
                        }}
                        className={cn(input, "mt-1.5")}
                      >
                        <option value="">No job selected</option>
                        {(jobsQuery.data?.jobs ?? []).map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.company} — {item.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    {jobsQuery.isError && (
                      <p className="text-xs text-muted-foreground">
                        Job listings could not be loaded. You can still paste a job description
                        below.
                      </p>
                    )}
                    <label className="block text-xs font-medium">
                      Or paste a job description
                      <textarea
                        value={jobDescription}
                        onChange={(event) => {
                          setJobDescription(event.target.value);
                          if (!event.target.value) setJobId("");
                        }}
                        maxLength={MAX_ANALYSIS_JOB_DESCRIPTION_LENGTH}
                        rows={5}
                        placeholder="Paste the role's responsibilities and requirements for a keyword comparison."
                        className={cn(input, "mt-1.5 resize-y")}
                      />
                    </label>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="max-w-sm text-xs text-muted-foreground">
                        AI suggestions use only details already present in your resume. Verify every
                        change for accuracy.
                      </p>
                      <button
                        className={primaryButton}
                        disabled={
                          !USE_API ||
                          analyze.isPending ||
                          subscriptionQuery.isLoading ||
                          subscriptionQuery.isError ||
                          !subscriptionQuery.data?.analysis_allowed
                        }
                        onClick={() => analyze.mutate()}
                      >
                        {analyze.isPending ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <Sparkles className="size-4" />
                        )}
                        {analyze.isPending ? "Analyzing…" : "Analyze my resume"}
                      </button>
                    </div>
                    {!USE_API && (
                      <p className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs text-warning">
                        Connect CareerOS to a FastAPI backend to enable secure server-side resume
                        analysis.
                      </p>
                    )}
                    {latestAnalysisQuery.isError && (
                      <p
                        role="alert"
                        className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive"
                      >
                        {latestAnalysisQuery.error instanceof ApiError
                          ? latestAnalysisQuery.error.message
                          : "Previous analysis could not be loaded."}{" "}
                        <button
                          className="font-medium underline"
                          disabled={latestAnalysisQuery.isFetching}
                          onClick={() => latestAnalysisQuery.refetch()}
                        >
                          {latestAnalysisQuery.isFetching ? "Retrying…" : "Retry"}
                        </button>
                      </p>
                    )}
                    {latestAnalysisQuery.isLoading && !analysis && (
                      <p className="text-xs text-muted-foreground">
                        Checking for a saved analysis…
                      </p>
                    )}
                  </div>
                </DialogContent>
              </Dialog>
            </div>
          </div>
          <div
            className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
            role="status"
          >
            {analyze.isPending ? (
              "Analyzing saved resume…"
            ) : analysis ? (
              <>
                <CheckCircle2 className="size-3.5 text-primary" />
                <span>Analysis complete</span>
              </>
            ) : (
              "Not analyzed yet"
            )}
            {analysisCompletedAt && (
              <span>
                ·{" "}
                {new Date(analysisCompletedAt).toLocaleString(undefined, {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </span>
            )}
          </div>
        </header>

        {USE_API &&
          (subscriptionQuery.isLoading ||
            subscriptionQuery.isError ||
            subscriptionQuery.data?.plan !== "PREMIUM") && (
            <section className="rounded-lg border bg-card px-3 py-2">
              {subscriptionQuery.isLoading ? (
                <p className="text-sm text-muted-foreground">Checking analysis access…</p>
              ) : subscriptionQuery.isError ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="text-destructive">
                    {subscriptionQuery.error instanceof ApiError
                      ? subscriptionQuery.error.message
                      : "Analysis usage could not be loaded."}{" "}
                    New analysis is paused until access can be verified.
                  </span>
                  <button
                    className="font-medium text-primary underline"
                    disabled={subscriptionQuery.isFetching}
                    onClick={() => subscriptionQuery.refetch()}
                  >
                    {subscriptionQuery.isFetching ? "Retrying…" : "Retry"}
                  </button>
                </div>
              ) : subscriptionQuery.data ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>
                    Free plan · {subscriptionQuery.data.used_free_credits} of{" "}
                    {subscriptionQuery.data.total_free_credits} analyses used ·{" "}
                    {subscriptionQuery.data.remaining_free_credits} remaining
                  </span>
                  {subscriptionQuery.data.remaining_free_credits === 1 && (
                    <span>Your last free analysis. Saved results remain available.</span>
                  )}
                </div>
              ) : null}
            </section>
          )}

        {subscriptionQuery.data?.upgrade_required && (
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/25 bg-primary/5 p-3">
            <div>
              <h2 className="font-semibold">Unlock Your Full Career Potential</h2>
              <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                You&apos;ve used all {subscriptionQuery.data.total_free_credits} free resume
                analyses. Upgrade to CareerOS Premium to continue analyzing and optimizing your
                resumes.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button className={primaryButton} onClick={() => navigate({ to: "/premium" })}>
                View Plans
              </button>
              <button className={button} onClick={() => setUpgradeDialogOpen(true)}>
                Upgrade details
              </button>
            </div>
          </section>
        )}

        <AnalysisSummary analysis={analysis} />
        {analyze.error && (
          <p
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
          >
            {analysisErrorMessage(analyze.error)}
          </p>
        )}
        {latestAnalysisQuery.isError && (
          <p role="alert" className="text-sm text-destructive">
            Previous analysis could not be loaded.{" "}
            <button
              className="underline"
              disabled={latestAnalysisQuery.isFetching}
              onClick={() => latestAnalysisQuery.refetch()}
            >
              Retry saved analysis
            </button>
          </p>
        )}
        <div className="flex gap-2 @min-[880px]:hidden" role="group" aria-label="Workspace view">
          <button
            className={cn(
              button,
              "flex-1",
              mobileWorkspace === "analysis" && "border-primary bg-primary/5 text-primary",
            )}
            aria-pressed={mobileWorkspace === "analysis"}
            aria-controls="analysis-workspace"
            onClick={() => setMobileWorkspace("analysis")}
          >
            Analysis
          </button>
          <button
            className={cn(
              button,
              "flex-1",
              mobileWorkspace === "preview" && "border-primary bg-primary/5 text-primary",
            )}
            aria-pressed={mobileWorkspace === "preview"}
            aria-controls="resume-preview-workspace"
            onClick={() => setMobileWorkspace("preview")}
          >
            Resume Preview
          </button>
        </div>
        <div className="grid items-start gap-4 @min-[880px]:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
          <div
            id="analysis-workspace"
            className={cn(
              "min-w-0 rounded-xl border bg-card p-4 [overflow-wrap:anywhere] @min-[880px]:block",
              mobileWorkspace !== "analysis" && "hidden",
            )}
          >
            <AnalysisDashboard
              analysis={analysis}
              data={data}
              decisions={decisions}
              drafts={drafts}
              acceptedCount={acceptedCount}
              savePending={saveVersion.isPending}
              saveError={saveVersion.error?.message}
              onDecision={(index, decision) =>
                setDecisions((current) => ({ ...current, [index]: decision }))
              }
              onDraftChange={(index, value) =>
                setDrafts((current) => ({ ...current, [index]: value }))
              }
              onSave={() => saveVersion.mutate()}
              emptyState={
                <div className="py-10 text-center">
                  <Sparkles className="mx-auto size-6 text-primary" />
                  <h2 className="mt-3 font-semibold">
                    {latestAnalysisQuery.isLoading
                      ? "Loading saved analysis…"
                      : analyze.isPending
                        ? "Analyzing your resume…"
                        : "Your resume, ready for review"}
                  </h2>
                  <p className="mx-auto mt-2 max-w-sm text-sm text-muted-foreground">
                    Review structure, compare job keywords and choose wording improvements. Saved
                    versions remain available in Version History.
                  </p>
                  <button className={cn(button, "mt-4")} onClick={() => setSettingsOpen(true)}>
                    Configure analysis
                  </button>
                </div>
              }
              versionHistory={
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h2 className="font-semibold">Version History</h2>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Originals are preserved; optimized versions remain separate documents.
                      </p>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {versions.length} version{versions.length === 1 ? "" : "s"}
                    </span>
                  </div>
                  <ol className="mt-4 space-y-2">
                    {versions.map(({ record: item, version }) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() =>
                            navigate({
                              to: "/resumes/optimizer/$resumeId",
                              params: { resumeId: item.id },
                            })
                          }
                          className={cn(
                            "flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left text-sm hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            item.id === record.id && "border-primary/40 bg-primary/5",
                          )}
                        >
                          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-xs font-medium">
                            {version ?? "O"}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">
                              {resumeVersionTitle(item.title, version)}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {item.data?.studio
                                ? `${item.data.studio.changes.length} accepted change${item.data.studio.changes.length === 1 ? "" : "s"}`
                                : "Original resume"}
                            </span>
                          </span>
                          {item.id === record.id && (
                            <span className="text-xs font-medium text-primary">Current</span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ol>
                  {data.studio?.changes.length ? (
                    <div className="mt-4 border-t pt-4">
                      <h3 className="text-sm font-semibold">Changes in this version</h3>
                      <div className="mt-3 space-y-3">
                        {data.studio.changes.map((change, index) => (
                          <ChangeComparison key={`${change.section}-${index}`} change={change} />
                        ))}
                      </div>
                    </div>
                  ) : null}
                </section>
              }
            />
          </div>
          <aside
            id="resume-preview-workspace"
            aria-label="Resume preview workspace"
            className={cn(
              "min-w-0 @min-[880px]:sticky @min-[880px]:top-24 @min-[880px]:block",
              mobileWorkspace !== "preview" && "hidden",
            )}
          >
            <div className="flex h-[calc(100dvh-7rem)] min-h-[360px] max-h-[1000px] flex-col overflow-hidden rounded-xl border bg-card">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-3">
                <h2 className="text-sm font-semibold">Resume Preview</h2>
                <label className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                  <span className="sr-only">Resume version</span>
                  <select
                    className="min-w-0 max-w-56 rounded-md border bg-background px-2 py-1.5 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                    value={record.id}
                    onChange={(event) =>
                      navigate({
                        to: "/resumes/optimizer/$resumeId",
                        params: { resumeId: event.target.value },
                      })
                    }
                  >
                    {versions.map(({ record: item, version }) => (
                      <option key={item.id} value={item.id}>
                        {version === null ? "Original" : `Optimized · v${version}`}
                        {item.id === record.id ? " (Current)" : ""}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="min-h-0 flex-1">
                <ResumePreview
                  ref={documentRef}
                  data={data}
                  template={record.template}
                  workspaceControls
                />
              </div>
            </div>
          </aside>
        </div>
      </div>
      <AlertDialog
        open={upgradeDialogOpen}
        onOpenChange={(open) => {
          setUpgradeDialogOpen(open);
          if (!open && typeof window !== "undefined") {
            window.sessionStorage.setItem("careeros-upgrade-prompt-dismissed", "true");
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Unlock Your Full Career Potential</AlertDialogTitle>
            <AlertDialogDescription>
              You&apos;ve used all {subscriptionQuery.data?.total_free_credits ?? 3} free resume
              analyses. Upgrade to CareerOS Premium to continue analyzing and optimizing your
              resumes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Maybe Later</AlertDialogCancel>
            <AlertDialogAction onClick={() => navigate({ to: "/premium" })}>
              View Plans
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

type AnalysisDashboardProps = {
  analysis: Analysis | null;
  versionHistory?: ReactNode;
  emptyState?: ReactNode;
  data: ResumeData;
  selectedJobTitle?: string | undefined;
  decisions: Record<number, Decision>;
  drafts: Record<number, string>;
  acceptedCount: number;
  savePending: boolean;
  saveError?: string | undefined;
  onDecision: (index: number, decision: Decision) => void;
  onDraftChange: (index: number, value: string) => void;
  onSave: () => void;
};

export function AnalysisDashboard({
  analysis,
  versionHistory,
  emptyState,
  data,
  selectedJobTitle,
  decisions,
  drafts,
  acceptedCount,
  savePending,
  saveError,
  onDecision,
  onDraftChange,
  onSave,
}: AnalysisDashboardProps) {
  const strengths = analysis?.checks.filter((check) => check.passed) ?? [];
  const improvements = analysis?.checks.filter((check) => !check.passed) ?? [];
  if (!analysis)
    return (
      <AnalysisTabs available={false} versionHistory={versionHistory}>
        <TabsContent value="overview">{emptyState}</TabsContent>
      </AnalysisTabs>
    );
  return (
    <section aria-label="Resume analysis report" className="space-y-4">
      <AnalysisTabs versionHistory={versionHistory}>
        <TabsContent value="overview" className="mt-4 space-y-4">
          <div className="space-y-4">
            <article className="border-b pb-5 last:border-b-0">
              <div className="flex items-center gap-4">
                <ScoreIndicator score={analysis.score} />
                <div>
                  <p className="text-sm font-semibold">Structural completeness</p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {strengths.length} of {analysis.checks.length} structural checks passed, with{" "}
                    {analysis.suggestions.length} suggestions to review.
                  </p>
                </div>
              </div>
              <div className="mt-5 border-t pt-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium">Resume completeness</span>
                  <span className="tabular-nums text-muted-foreground">
                    {strengths.length} / {analysis.checks.length} checks
                  </span>
                </div>
                <Progress
                  aria-label="Structural checks passed"
                  value={
                    analysis.checks.length ? (100 * strengths.length) / analysis.checks.length : 0
                  }
                  className="mt-2"
                />
                <p className="mt-2 text-[11px] text-muted-foreground">
                  Based on the structural checks returned in this analysis.
                </p>
              </div>
            </article>

            <article className="border-b pb-5 last:border-b-0">
              <h3 className="text-sm font-semibold">Key strengths</h3>
              {strengths.length ? (
                <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                  {strengths.map((check) => (
                    <li key={check.criterion} className="flex items-start gap-2 text-sm">
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                      <span>
                        <span className="font-medium">{check.criterion}</span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {check.detail}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState text="No structural checks passed in this analysis." />
              )}
              <h3 className="mt-5 border-t pt-4 text-sm font-semibold">
                Important improvement areas
              </h3>
              {improvements.length ? (
                <ul className="mt-3 space-y-2">
                  {improvements.map((check) => (
                    <li key={check.criterion} className="flex items-start gap-2 text-sm">
                      <AlertCircle className="mt-0.5 size-4 shrink-0 text-warning" />
                      <span>
                        <span className="font-medium">{check.criterion}</span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {check.detail}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState text="No structural improvement areas were identified." />
              )}
            </article>
          </div>

          <article className="border-b pb-5 last:border-b-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">Suggested next steps</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Review the first suggestions here, or open Recommendations for every edit.
                </p>
              </div>
            </div>
            {analysis.suggestions.length ? (
              <ul className="mt-3 gap-2 space-y-2">
                {analysis.suggestions.slice(0, 3).map((suggestion, index) => (
                  <li key={`${suggestion.section}-${index}`} className="rounded-lg border p-3">
                    <p className="text-xs font-medium text-primary">{suggestion.section}</p>
                    <p className="mt-1 line-clamp-3 text-xs text-muted-foreground">
                      {suggestion.reason}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState text="No improvement suggestions were returned." />
            )}
          </article>
        </TabsContent>

        <TabsContent value="ats" className="mt-4 space-y-4">
          <article className="border-b pb-5 last:border-b-0">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold">Resume structure and completeness</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Each available structural check can be expanded for its analysis detail.
                </p>
              </div>
              <Badge variant="outline">{analysis.score}% complete</Badge>
            </div>
            <Accordion type="multiple" className="mt-3 divide-y">
              {analysis.checks.map((check, index) => (
                <AccordionItem
                  key={check.criterion}
                  value={`check-${index}`}
                  className="border-b-0"
                >
                  <AccordionTrigger className="py-3 hover:no-underline">
                    <span className="flex min-w-0 items-center gap-2 text-left">
                      {check.passed ? (
                        <CheckCircle2 className="size-4 shrink-0 text-success" />
                      ) : (
                        <AlertCircle className="size-4 shrink-0 text-warning" />
                      )}
                      <span className="truncate text-sm font-medium">{check.criterion}</span>
                      <span className="ml-auto mr-2 text-xs tabular-nums text-muted-foreground">
                        {check.passed ? check.points : 0}/{check.points}
                      </span>
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="pl-6 text-xs leading-relaxed text-muted-foreground">
                    {check.detail}
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </article>

          <div className="grid gap-4 lg:grid-cols-2">
            <article className="border-b pb-5 last:border-b-0">
              <h3 className="text-sm font-semibold">Readability feedback</h3>
              {analysis.readability_feedback.length ? (
                <ul className="mt-3 space-y-2">
                  {analysis.readability_feedback.map((feedback, index) => (
                    <li key={`${feedback}-${index}`} className="flex items-start gap-2 text-sm">
                      <Sparkles className="mt-0.5 size-3.5 shrink-0 text-primary" />
                      <span>{feedback}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState text="No specific readability feedback was returned." />
              )}
            </article>
            <article className="border-b pb-5 last:border-b-0">
              <h3 className="text-sm font-semibold">Formatting analysis</h3>
              <EmptyState text="Formatting and PDF parsing are not evaluated by this analysis. Review the document preview before sharing." />
            </article>
          </div>

          <article className="border-b pb-5 last:border-b-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">What this score measures</h3>
              <Badge variant="secondary">CareerOS structural rubric</Badge>
            </div>
            <p className="mt-3 rounded-lg bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
              {analysis.note} These checks measure structure and completeness, not parsing success
              or job-specific compatibility. This is not a score from an employer's ATS.
            </p>
          </article>

          <KeywordCoverage analysis={analysis} selectedJobTitle={selectedJobTitle} />
        </TabsContent>

        <TabsContent value="skills" className="mt-4 space-y-5">
          <div>
            <h3 className="mb-3 text-sm font-semibold">Skills in your saved resume</h3>
            {data.skills.some((group) => group.skills.length) ? (
              <div className="space-y-3">
                {data.skills
                  .filter((group) => group.skills.length)
                  .map((group) => (
                    <KeywordList key={group.id} title={group.category} keywords={group.skills} />
                  ))}
              </div>
            ) : (
              <EmptyState text="No skills are listed in this resume." />
            )}
          </div>
          <KeywordCoverage analysis={analysis} selectedJobTitle={selectedJobTitle} showCategories />
        </TabsContent>

        <TabsContent value="content" className="mt-4 space-y-4">
          <div>
            <h3 className="text-sm font-semibold">Readability and clarity</h3>
            {analysis.readability_feedback.length ? (
              <ul className="mt-2 list-disc space-y-2 pl-5 text-sm">
                {analysis.readability_feedback.map((feedback, index) => (
                  <li key={index}>{feedback}</li>
                ))}
              </ul>
            ) : (
              <EmptyState text="No readability feedback was returned." />
            )}
          </div>
          <ContentReview analysis={analysis} data={data} />
        </TabsContent>

        <TabsContent value="recommendations" className="mt-4 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold">Improvement recommendations</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Accept or dismiss suggestions one at a time. Accepted changes are saved as a new
                resume version; your original stays unchanged.
              </p>
            </div>
          </div>
          {analysis.suggestions.length === 0 ? (
            <div className="rounded-xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
              No wording suggestions were returned. Your resume remains unchanged.
            </div>
          ) : (
            <div className="space-y-3">
              {analysis.suggestions.map((suggestion, index) => (
                <article
                  key={`${suggestion.section}-${index}`}
                  className="flex min-h-24 flex-col justify-center rounded-xl border bg-card px-4 py-3 shadow-soft"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-medium text-primary">{suggestion.section}</p>
                      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                        {suggestion.reason}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline">
                        {decisions[index] ? "Reviewed" : "Needs review"}
                      </Badge>
                      {decisions[index] && (
                        <Badge
                          variant={decisions[index] === "accepted" ? "secondary" : "outline"}
                          className={
                            decisions[index] === "accepted"
                              ? "border-success/30 bg-success/5 text-success"
                              : "text-muted-foreground"
                          }
                        >
                          {decisions[index] === "accepted" ? "Accepted" : "Dismissed"}
                        </Badge>
                      )}
                    </div>
                  </div>
                  <div className="mt-3 grid gap-3 @min-[540px]/analysis:grid-cols-2">
                    <div className="rounded-lg bg-muted/40 p-3">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Original content
                      </p>
                      <p className="mt-1 text-sm leading-relaxed">
                        {suggestion.original ||
                          "No exact source text was returned; this suggestion cannot be applied automatically."}
                      </p>
                    </div>
                    <label className="block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Suggested improvement
                      <textarea
                        value={drafts[index] ?? suggestion.suggested}
                        onChange={(event) => onDraftChange(index, event.target.value)}
                        rows={3}
                        maxLength={2000}
                        disabled={!suggestion.original.trim()}
                        className={cn(input, "mt-1.5 resize-y text-sm font-normal normal-case")}
                      />
                    </label>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">
                      Verify the proposed wording before saving.
                    </p>
                    <div className="flex gap-2">
                      <button
                        className={cn(button, "px-2.5 py-1.5 text-xs")}
                        aria-pressed={decisions[index] === "rejected"}
                        onClick={() => onDecision(index, "rejected")}
                      >
                        <X className="size-3.5" /> Dismiss
                      </button>
                      <button
                        className={cn(primaryButton, "px-2.5 py-1.5 text-xs")}
                        disabled={!suggestion.original.trim() || !drafts[index]?.trim()}
                        aria-pressed={decisions[index] === "accepted"}
                        onClick={() => onDecision(index, "accepted")}
                      >
                        <Check className="size-3.5" /> Accept
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
            <p className="text-xs text-muted-foreground">
              {acceptedCount} accepted · Source resume preserved
            </p>
            <button
              className={primaryButton}
              disabled={!acceptedCount || savePending}
              onClick={onSave}
            >
              {savePending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Check className="size-4" />
              )}
              Save{" "}
              {acceptedCount
                ? `${acceptedCount} accepted change${acceptedCount === 1 ? "" : "s"}`
                : "as new version"}
            </button>
          </div>
          {saveError && (
            <p role="alert" className="text-sm text-destructive">
              {saveError}
            </p>
          )}
        </TabsContent>
      </AnalysisTabs>
    </section>
  );
}

export function AnalysisSummary({ analysis }: { analysis: Analysis | null }) {
  if (!analysis)
    return (
      <section
        aria-label="Analysis summary"
        className="grid grid-cols-2 gap-3 @min-[700px]:grid-cols-4"
      >
        {[
          "Structural completeness",
          "Keyword match",
          "Identified strengths",
          "Improvement suggestions",
        ].map((label) => (
          <MetricCard key={label} label={label} value="—" detail="Not analyzed yet" />
        ))}
      </section>
    );
  const keywordsTotal = analysis.covered_keywords.length + analysis.missing_keywords.length;
  const keywordMatch =
    analysis.job_description_provided && keywordsTotal
      ? Math.round((100 * analysis.covered_keywords.length) / keywordsTotal)
      : null;
  const strengths = analysis.checks.filter((check) => check.passed);

  return (
    <section aria-label="Analysis summary">
      <div className="grid grid-cols-2 gap-3 @min-[700px]:grid-cols-4">
        <MetricCard
          label="Structural completeness"
          value={`${analysis.score}%`}
          detail="Structure only · not an employer ATS score"
        />
        <MetricCard
          label="Keyword match"
          value={keywordMatch === null ? "—" : `${keywordMatch}%`}
          detail={
            keywordMatch === null
              ? "Job keyword data unavailable"
              : `${analysis.covered_keywords.length} of ${keywordsTotal} keywords found`
          }
        />
        <MetricCard
          label="Identified strengths"
          value={String(strengths.length)}
          detail={`of ${analysis.checks.length} structural checks passed`}
        />
        <MetricCard
          label="Improvement suggestions"
          value={String(analysis.suggestions.length)}
          detail="Grounded text edits to review"
        />
      </div>
    </section>
  );
}

const analysisTabs = [
  ["overview", "Overview"],
  ["ats", "ATS Analysis"],
  ["skills", "Skills Analysis"],
  ["content", "Content Review"],
  ["recommendations", "Recommendations"],
  ["history", "Version History"],
] as const;

function AnalysisTabs({
  children,
  versionHistory,
  available = true,
}: {
  children: ReactNode;
  versionHistory?: ReactNode;
  available?: boolean;
}) {
  const [tab, setTab] = useState("overview");
  return (
    <Tabs value={tab} onValueChange={setTab} className="@container/analysis min-w-0">
      <label className="block text-xs font-medium @min-[460px]/analysis:hidden">
        Analysis section
        <select
          value={tab}
          onChange={(event) => setTab(event.target.value)}
          className={cn(input, "mt-1.5")}
        >
          {analysisTabs.map(([value, label]) => (
            <option
              key={value}
              value={value}
              disabled={!available && value !== "overview" && value !== "history"}
            >
              {label}
            </option>
          ))}
        </select>
      </label>
      <TabsList
        aria-label="Resume analysis sections"
        className="hidden h-auto w-full grid-cols-3 gap-1 rounded-lg border bg-muted/40 p-1 @min-[460px]/analysis:grid"
      >
        {analysisTabs.map(([value, label]) => (
          <TabsTrigger
            key={value}
            value={value}
            disabled={!available && value !== "overview" && value !== "history"}
            className="min-w-0 px-1.5 py-2 text-xs data-[state=active]:border data-[state=active]:border-primary/25 data-[state=active]:bg-background data-[state=active]:font-semibold data-[state=active]:text-primary data-[state=active]:shadow-sm"
          >
            {label}
          </TabsTrigger>
        ))}
      </TabsList>
      {children}
      <TabsContent value="history" className="mt-4">
        {versionHistory ?? <EmptyState text="No version history is available." />}
      </TabsContent>
    </Tabs>
  );
}

function MetricCard({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <article className="flex min-h-24 flex-col justify-center rounded-xl border bg-card px-4 py-3 shadow-soft">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p>
      <p className="mt-1 text-[11px] text-muted-foreground">{detail}</p>
    </article>
  );
}

function ScoreIndicator({ score }: { score: number }) {
  const radius = 30;
  const circumference = 2 * Math.PI * radius;
  return (
    <div
      role="img"
      aria-label={`Structural completeness score ${score} out of 100`}
      className="relative grid size-[76px] shrink-0 place-items-center"
    >
      <svg viewBox="0 0 76 76" className="absolute inset-0 -rotate-90">
        <circle
          cx="38"
          cy="38"
          r={radius}
          fill="none"
          stroke="currentColor"
          className="text-muted"
          strokeWidth="6"
        />
        <circle
          cx="38"
          cy="38"
          r={radius}
          fill="none"
          stroke="currentColor"
          className="text-primary"
          strokeWidth="6"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - score / 100)}
          strokeLinecap="round"
        />
      </svg>
      <span className="text-sm font-semibold tabular-nums">{score}</span>
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return <p className="mt-2 text-xs text-muted-foreground">{text}</p>;
}

function KeywordCoverage({
  analysis,
  selectedJobTitle,
  showCategories = false,
}: {
  analysis: Analysis;
  selectedJobTitle?: string | undefined;
  showCategories?: boolean;
}) {
  const hasKeywords = analysis.covered_keywords.length + analysis.missing_keywords.length > 0;
  const matched = analysis.covered_keywords;
  const missing = analysis.missing_keywords;
  const total = matched.length + missing.length;
  const percentage =
    analysis.job_description_provided && total ? Math.round((100 * matched.length) / total) : null;

  return (
    <article className="border-b pb-5 last:border-b-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">
            {showCategories ? "Skills and keyword coverage" : "Job keyword coverage"}
          </h3>
          {selectedJobTitle && (
            <p className="mt-1 text-xs text-muted-foreground">Compared with {selectedJobTitle}</p>
          )}
        </div>
        {percentage !== null && <Badge variant="outline">{percentage}% matched</Badge>}
      </div>
      {!analysis.job_description_provided ? (
        <EmptyState text="Add a job description and analyze again to see job-specific keyword coverage." />
      ) : !hasKeywords ? (
        <EmptyState text="No relevant skills could be extracted from this job description." />
      ) : (
        <>
          <p className="mt-2 text-xs text-muted-foreground">
            {matched.length} of {total} extracted keywords were found in your resume text. Only add
            a missing skill if it is true for you.
          </p>
          {showCategories && (
            <div className="mt-4 rounded-lg border border-dashed p-3">
              <p className="text-xs font-medium">Partially matched skills</p>
              <EmptyState text="Partial matches are not identified by the current analysis response." />
            </div>
          )}
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <KeywordList title="Matched skills" keywords={matched} />
            <KeywordList title="Missing skills" keywords={missing} />
          </div>
        </>
      )}
    </article>
  );
}

function ContentReview({ analysis, data }: { analysis: Analysis; data: ResumeData }) {
  const sections = [
    { key: "summary", title: "Professional Summary" },
    { key: "skills", title: "Technical Skills" },
    { key: "education", title: "Education" },
    { key: "experience", title: "Work Experience" },
    { key: "internships", title: "Internships" },
    { key: "projects", title: "Projects" },
    { key: "certifications", title: "Certifications" },
    { key: "achievements", title: "Achievements" },
  ];

  return (
    <div className="space-y-4">
      <div className="mb-3">
        <h3 className="text-sm font-semibold">Section-by-section content review</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Expand a section to see saved resume content and matching analysis feedback.
        </p>
      </div>
      <Accordion type="multiple" className="divide-y">
        {sections.map((section) => {
          const currentContent = resumeSectionContent(data, section.key);
          const feedback = analysis.suggestions.filter((suggestion) =>
            suggestionMatchesSection(suggestion.section, section.key),
          );
          return (
            <AccordionItem key={section.key} value={section.key} className="border-b-0">
              <AccordionTrigger className="py-3 hover:no-underline">
                <span className="flex min-w-0 items-center gap-2 text-left">
                  <span className="truncate text-sm font-medium">{section.title}</span>
                  <Badge variant="outline" className="shrink-0">
                    {feedback.length
                      ? `${feedback.length} suggestion${feedback.length === 1 ? "" : "s"}`
                      : "No feedback"}
                  </Badge>
                </span>
              </AccordionTrigger>
              <AccordionContent className="space-y-3">
                <div className="rounded-lg bg-muted/40 p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Current content
                  </p>
                  {currentContent.length ? (
                    <ul className="mt-2 space-y-2">
                      {currentContent.map((item, index) => (
                        <li
                          key={`${item}-${index}`}
                          className="whitespace-pre-wrap text-xs leading-relaxed"
                        >
                          {item}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <EmptyState text="No content is currently saved in this section." />
                  )}
                </div>
                {feedback.length ? (
                  feedback.map((suggestion, index) => (
                    <div key={`${suggestion.section}-${index}`} className="rounded-lg border p-3">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Analysis feedback · Identified issue
                      </p>
                      <p className="mt-1 text-xs leading-relaxed">{suggestion.reason}</p>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Current text
                          </p>
                          <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed">
                            {suggestion.original || "No exact source text was returned."}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Suggested improvement
                          </p>
                          <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed">
                            {suggestion.suggested}
                          </p>
                        </div>
                      </div>
                    </div>
                  ))
                ) : (
                  <EmptyState text="No section-specific suggestion was returned." />
                )}
              </AccordionContent>
            </AccordionItem>
          );
        })}
      </Accordion>
      {analysis.suggestions.some(
        (suggestion) =>
          !sections.some((section) => suggestionMatchesSection(suggestion.section, section.key)),
      ) && (
        <p className="mt-3 rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
          Some suggestions do not map to a standard resume section. They remain available in
          Recommendations.
        </p>
      )}
    </div>
  );
}

function resumeSectionContent(data: ResumeData, section: string): string[] {
  const join = (...values: (string | boolean)[]) =>
    values.filter((value) => typeof value === "string" && value.trim()).join(" · ");
  switch (section) {
    case "summary":
      return data.summary.trim() ? [data.summary] : [];
    case "skills":
      return data.skills
        .filter((group) => group.skills.length)
        .map((group) => join(group.category, group.skills.join(", ")));
    case "education":
      return data.education
        .map((item) =>
          join(item.degree, item.field, item.institution, item.start, item.end, item.grade),
        )
        .filter(Boolean);
    case "experience":
      return data.experience
        .filter((item) => !item.type.toLowerCase().includes("intern"))
        .flatMap((item) => [
          join(item.title, item.company, item.start, item.end, item.location),
          ...item.bullets,
          ...item.achievements,
        ])
        .filter(Boolean);
    case "internships":
      return data.experience
        .filter((item) => item.type.toLowerCase().includes("intern"))
        .flatMap((item) => [
          join(item.title, item.company, item.start, item.end, item.location),
          ...item.bullets,
          ...item.achievements,
        ])
        .filter(Boolean);
    case "projects":
      return data.projects
        .flatMap((item) => [
          join(item.name, item.tech, item.repo, item.demo),
          item.description,
          ...item.bullets,
        ])
        .filter(Boolean);
    case "certifications":
      return data.certifications
        .map((item) => join(item.name, item.issuer, item.date, item.url))
        .filter(Boolean);
    case "achievements":
      return data.achievements
        .map((item) => join(item.title, item.issuer, item.date, item.description))
        .filter(Boolean);
    default:
      return [];
  }
}

function suggestionMatchesSection(suggestionSection: string, section: string) {
  const value = suggestionSection.toLowerCase();
  const terms: Record<string, string[]> = {
    summary: ["summary", "profile", "objective"],
    skills: ["skill", "technical"],
    education: ["education", "academic"],
    experience: ["experience", "employment", "work"],
    internships: ["internship", "intern"],
    projects: ["project"],
    certifications: ["certification", "license"],
    achievements: ["achievement", "award", "accomplishment"],
  };
  return (terms[section] ?? []).some((term) => value.includes(term));
}

function analysisErrorMessage(error: unknown) {
  if (error instanceof ApiError && error.status === 422 && Array.isArray(error.details)) {
    const details = error.details.flatMap((item) => {
      if (typeof item !== "object" || item === null) return [];
      const field = "field" in item && typeof item.field === "string" ? item.field : "field";
      const message = "message" in item && typeof item.message === "string" ? item.message : "";
      return message ? [`${field}: ${message}`] : [];
    });
    if (details.length) return details.join("; ");
  }
  return error instanceof Error ? error.message : "Resume analysis failed. Please try again.";
}

function KeywordList({ title, keywords }: { title: string; keywords: string[] }) {
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium">{title}</p>
      {keywords.length ? (
        <div className="flex flex-wrap gap-1.5">
          {keywords.map((keyword) => (
            <span key={keyword} className="rounded-md border px-2 py-1 text-xs">
              {keyword}
            </span>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">None identified</p>
      )}
    </div>
  );
}

function ChangeComparison({ change }: { change: ResumeStudioChange }) {
  return (
    <article className="rounded-lg border p-3">
      <p className="text-xs font-medium text-primary">
        {change.section} · {change.reason}
      </p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <div>
          <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            Original
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{change.original}</p>
        </div>
        <div>
          <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            Optimized
          </p>
          <p className="mt-1 text-xs leading-relaxed">{change.suggested}</p>
        </div>
      </div>
    </article>
  );
}

function applyChange(data: ResumeData, change: ResumeStudioChange): ResumeData {
  const replace = (value: string) => (value === change.original ? change.suggested : value);
  const section = change.section.toLowerCase();
  if (section.includes("summary")) return { ...data, summary: replace(data.summary) };
  if (section.includes("experience") || section.includes("internship")) {
    return {
      ...data,
      experience: data.experience.map((item) => ({
        ...item,
        title: replace(item.title),
        company: replace(item.company),
        bullets: item.bullets.map(replace),
        achievements: item.achievements.map(replace),
      })),
    };
  }
  if (section.includes("project")) {
    return {
      ...data,
      projects: data.projects.map((item) => ({
        ...item,
        name: replace(item.name),
        description: replace(item.description),
        tech: replace(item.tech),
        bullets: item.bullets.map(replace),
      })),
    };
  }
  if (section.includes("skill")) {
    return {
      ...data,
      skills: data.skills.map((group) => ({
        ...group,
        category: replace(group.category),
        skills: group.skills.map(replace),
      })),
    };
  }
  if (section.includes("education")) {
    return {
      ...data,
      education: data.education.map((item) => ({
        ...item,
        degree: replace(item.degree),
        field: replace(item.field),
        institution: replace(item.institution),
      })),
    };
  }
  if (section.includes("certification")) {
    return {
      ...data,
      certifications: data.certifications.map((item) => ({
        ...item,
        name: replace(item.name),
        issuer: replace(item.issuer),
      })),
    };
  }
  if (section.includes("achievement")) {
    return {
      ...data,
      achievements: data.achievements.map((item) => ({
        ...item,
        title: replace(item.title),
        description: replace(item.description),
      })),
    };
  }
  return data;
}
