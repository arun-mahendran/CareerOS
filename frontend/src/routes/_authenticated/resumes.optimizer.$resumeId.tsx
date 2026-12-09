import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  FileDown,
  Loader2,
  LockKeyhole,
  Sparkles,
  X,
} from "lucide-react";
import { PageHeader } from "@/components/app-shell";
import { ResumePreview } from "@/components/resume/preview";
import { Skeleton } from "@/components/ui/skeleton";
import { jobCatalogQuery } from "@/lib/job-catalog";
import {
  atsReadiness,
  emptyResume,
  normalize,
  type ResumeData,
  type ResumeStudioChange,
} from "@/lib/resume/model";
import {
  buildResumeAnalysisPayload,
  jobDescriptionForAnalysis,
  MAX_ANALYSIS_JOB_DESCRIPTION_LENGTH,
  resumeExceedsAnalysisLimit,
} from "@/lib/resume/analysis";
import { createResume, resumesQuery } from "@/lib/resume/service";
import { exportPdf } from "@/lib/resume/export";
import { ApiError } from "@/services/api";
import { ai, USE_API } from "@/services/backend";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/resumes/optimizer/$resumeId")({
  head: () => ({
    meta: [
      { title: "AI Resume Optimizer — CareerOS" },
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
  "inline-flex items-center justify-center gap-1.5 rounded-lg border bg-card px-3 py-2 text-sm font-medium transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50";
const primaryButton =
  "inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";
const input =
  "w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground/70 focus:border-primary/40 focus:ring-2 focus:ring-ring/25";

function ResumeOptimizerPage() {
  const { resumeId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const resumesQueryResult = useQuery(resumesQuery);
  const jobsQuery = useQuery(jobCatalogQuery);
  const records = resumesQueryResult.data ?? [];
  const record = records.find((item) => item.id === resumeId);
  const data = useMemo(() => normalize(record?.data, emptyResume()), [record]);
  const [jobId, setJobId] = useState(record?.target_job_id ?? "");
  const [jobDescription, setJobDescription] = useState("");
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [decisions, setDecisions] = useState<Record<number, Decision>>({});
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const documentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setJobId(record?.target_job_id ?? "");
    setJobDescription("");
    setAnalysis(null);
    setDecisions({});
    setDrafts({});
  }, [resumeId, record?.target_job_id]);

  useEffect(() => {
    if (!jobId) return;
    const selected = jobsQuery.data?.jobs.find((item) => item.id === jobId);
    if (selected) setJobDescription(jobDescriptionForAnalysis(selected));
  }, [jobId, jobsQuery.data]);

  const analyze = useMutation({
    mutationFn: async () => {
      if (!USE_API)
        throw new Error("AI Resume Intelligence requires a configured FastAPI backend.");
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
      const result = await ai.analyzeResume(payload);
      if (!result.ok) throw new Error(result.error);
      return result;
    },
    onSuccess: (result) => {
      setAnalysis(result);
      setDecisions({});
      setDrafts(
        Object.fromEntries(
          result.suggestions.map((suggestion, index) => [index, suggestion.suggested]),
        ),
      );
    },
    onError: (error) => toast.error(analysisErrorMessage(error)),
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
      const version = (data.studio?.version ?? 1) + 1;
      const selectedJob = jobsQuery.data?.jobs.find((item) => item.id === jobId);
      const saved = await createResume({
        title: selectedJob ? `${selectedJob.title} · v${version}` : `${record.title} · v${version}`,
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
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Couldn't save a new resume version."),
  });

  async function downloadPdf() {
    if (!documentRef.current || !record) return;
    try {
      await exportPdf(documentRef.current, record.template, record.title);
      toast.message("In the print window, choose “Save as PDF” as the destination.");
    } catch {
      toast.error("Couldn't open the PDF export. Try again.");
    }
  }

  if (resumesQueryResult.isLoading)
    return (
      <div className="grid gap-6 lg:grid-cols-2">
        <Skeleton className="h-[70vh] rounded-xl" />
        <Skeleton className="h-[70vh] rounded-xl" />
      </div>
    );
  if (resumesQueryResult.isError)
    return (
      <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-sm">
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

  const sourceId = data.studio?.sourceResumeId ?? record.id;
  const versions = records
    .filter((item) => item.id === sourceId || item.data?.studio?.sourceResumeId === sourceId)
    .sort((a, b) => (a.data?.studio?.version ?? 1) - (b.data?.studio?.version ?? 1));
  const rubric = atsReadiness(data);
  const acceptedCount = Object.values(decisions).filter(
    (decision) => decision === "accepted",
  ).length;
  const selectedJob = jobsQuery.data?.jobs.find((item) => item.id === jobId);

  return (
    <>
      <PageHeader
        eyebrow="Resume Studio"
        title="AI Resume Optimizer"
        sub="Review an evidence-grounded analysis, choose the changes that fit, and save them as a separate version."
        right={
          <div className="flex flex-wrap gap-2">
            <button className={button} onClick={() => navigate({ to: "/resumes" })}>
              <ArrowLeft className="size-4" /> My resumes
            </button>
            <button className={button} onClick={downloadPdf}>
              <FileDown className="size-4" /> Download PDF
            </button>
          </div>
        }
      />

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{record.title}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {record.target_role || data.personal.title || "General resume"}
            {data.studio ? ` · Version ${data.studio.version}` : " · Original version"}
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-md bg-muted/50 px-2.5 py-1.5 text-xs text-muted-foreground">
          <LockKeyhole className="size-3.5" /> Private to your account
        </span>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.05fr)_minmax(360px,0.95fr)]">
        <div className="min-w-0 space-y-5">
          <section className="rounded-xl border bg-card p-5 shadow-soft">
            <div className="flex items-start gap-3">
              <span className="grid size-9 place-items-center rounded-lg bg-accent text-accent-foreground">
                <Sparkles className="size-4" />
              </span>
              <div>
                <h2 className="font-semibold">Start an analysis</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  We analyze your saved resume content. Nothing is changed until you accept a
                  suggestion and save a new version.
                </p>
              </div>
            </div>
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
                  Job listings could not be loaded. You can still paste a job description below.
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
                  disabled={!USE_API || analyze.isPending}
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
            </div>
          </section>

          {analyze.error && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
            >
              {analysisErrorMessage(analyze.error)}
            </div>
          )}

          {analysis && (
            <section
              aria-labelledby="analysis-report-title"
              className="space-y-4 rounded-xl border bg-card p-5 shadow-soft"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="eyebrow">Analysis report</p>
                  <h2 id="analysis-report-title" className="mt-1 font-semibold">
                    Resume readiness
                  </h2>
                </div>
                <div className="min-w-24 rounded-lg bg-accent/70 px-3 py-2 text-center">
                  <p className="text-2xl font-semibold tabular-nums">
                    {analysis.score}
                    <span className="text-sm">%</span>
                  </p>
                  <p className="text-[10px] text-muted-foreground">CareerOS rubric</p>
                </div>
              </div>
              <p className="rounded-lg border bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">
                {analysis.note} Each of the five checks is worth 20 points: contact details,
                summary, experience or projects, education or certification, and skills.
              </p>
              <ul className="divide-y rounded-lg border">
                {analysis.checks.map((check) => (
                  <li
                    key={check.criterion}
                    className="flex items-start gap-2.5 px-3 py-2.5 text-sm"
                  >
                    {check.passed ? (
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                    ) : (
                      <AlertCircle className="mt-0.5 size-4 shrink-0 text-warning" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{check.criterion}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {check.detail}
                      </span>
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {check.passed ? check.points : 0}/{check.points}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="rounded-lg border p-4">
                <h3 className="text-sm font-semibold">Grammar and readability</h3>
                {analysis.readability_feedback.length ? (
                  <ul className="mt-2 space-y-2 text-sm text-muted-foreground">
                    {analysis.readability_feedback.map((feedback, index) => (
                      <li key={`${feedback}-${index}`} className="flex items-start gap-2">
                        <Sparkles className="mt-0.5 size-3.5 shrink-0 text-primary" />
                        {feedback}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-xs text-muted-foreground">
                    No specific readability issues were identified.
                  </p>
                )}
              </div>

              {analysis.job_description_provided && (
                <div className="rounded-lg border p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">Job keyword coverage</h3>
                    {selectedJob && (
                      <span className="text-xs text-muted-foreground">{selectedJob.title}</span>
                    )}
                  </div>
                  {analysis.covered_keywords.length + analysis.missing_keywords.length === 0 ? (
                    <p className="mt-2 text-xs text-muted-foreground">
                      No relevant skills could be extracted from this job description.
                    </p>
                  ) : (
                    <>
                      <p className="mt-2 text-xs text-muted-foreground">
                        {analysis.covered_keywords.length} of{" "}
                        {analysis.covered_keywords.length + analysis.missing_keywords.length} skills
                        found in your resume text. Only add a missing skill if it is true for you.
                      </p>
                      <div className="mt-3 space-y-3">
                        <KeywordList
                          title="Already in your resume"
                          keywords={analysis.covered_keywords}
                        />
                        <KeywordList
                          title="Not found in your resume"
                          keywords={analysis.missing_keywords}
                        />
                      </div>
                    </>
                  )}
                </div>
              )}

              <div>
                <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">Improvement suggestions</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Review each change and accept or reject it individually.
                    </p>
                  </div>
                  <span className="text-xs text-muted-foreground">{acceptedCount} accepted</span>
                </div>
                {analysis.suggestions.length === 0 ? (
                  <div className="rounded-lg border border-dashed p-5 text-center text-sm text-muted-foreground">
                    No wording suggestions were returned. Your resume remains unchanged.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {analysis.suggestions.map((suggestion, index) => (
                      <article
                        key={`${suggestion.section}-${index}`}
                        className="rounded-lg border p-4"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-medium text-primary">{suggestion.section}</p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {suggestion.reason}
                            </p>
                          </div>
                          {decisions[index] && (
                            <span
                              className={cn(
                                "rounded px-2 py-1 text-[11px] font-medium",
                                decisions[index] === "accepted"
                                  ? "bg-success/10 text-success"
                                  : "bg-muted text-muted-foreground",
                              )}
                            >
                              {decisions[index] === "accepted" ? "Accepted" : "Rejected"}
                            </span>
                          )}
                        </div>
                        <div className="mt-3 space-y-2">
                          <div>
                            <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                              Original
                            </p>
                            <p className="mt-1 rounded-md bg-muted/40 p-2.5 text-sm leading-relaxed">
                              {suggestion.original ||
                                "No exact source text was returned; this suggestion cannot be applied automatically."}
                            </p>
                          </div>
                          <label className="block text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                            Proposed edit
                            <textarea
                              value={drafts[index] ?? suggestion.suggested}
                              onChange={(event) =>
                                setDrafts((current) => ({
                                  ...current,
                                  [index]: event.target.value,
                                }))
                              }
                              rows={3}
                              maxLength={2000}
                              disabled={!suggestion.original.trim()}
                              className={cn(
                                input,
                                "mt-1.5 resize-y text-sm font-normal normal-case",
                              )}
                            />
                          </label>
                        </div>
                        <div className="mt-3 flex justify-end gap-2">
                          <button
                            className={cn(button, "px-2.5 py-1.5 text-xs")}
                            aria-pressed={decisions[index] === "rejected"}
                            onClick={() =>
                              setDecisions((current) => ({ ...current, [index]: "rejected" }))
                            }
                          >
                            <X className="size-3.5" /> Reject
                          </button>
                          <button
                            className={cn(primaryButton, "px-2.5 py-1.5 text-xs")}
                            disabled={!suggestion.original.trim() || !drafts[index]?.trim()}
                            aria-pressed={decisions[index] === "accepted"}
                            onClick={() =>
                              setDecisions((current) => ({ ...current, [index]: "accepted" }))
                            }
                          >
                            <Check className="size-3.5" /> Accept
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                <p className="text-xs text-muted-foreground">
                  The source resume is preserved. Accepted edits are saved in a new version.
                </p>
                <button
                  className={primaryButton}
                  disabled={!acceptedCount || saveVersion.isPending}
                  onClick={() => saveVersion.mutate()}
                >
                  {saveVersion.isPending ? (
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
              {saveVersion.error && (
                <p role="alert" className="text-sm text-destructive">
                  {saveVersion.error.message}
                </p>
              )}
            </section>
          )}

          <section className="rounded-xl border bg-card p-5 shadow-soft">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold">Version history</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Originals are preserved; optimized versions remain separate documents.
                </p>
              </div>
              <span className="text-xs text-muted-foreground">
                {versions.length} version{versions.length === 1 ? "" : "s"}
              </span>
            </div>
            <ol className="mt-4 space-y-2">
              {versions.map((item) => (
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
                      "flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left text-sm hover:bg-muted/40",
                      item.id === record.id && "border-primary/40 bg-primary/5",
                    )}
                  >
                    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-xs font-medium">
                      {item.data?.studio?.version ?? "O"}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{item.title}</span>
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
        </div>

        <div className="min-w-0">
          <div className="sticky top-20 h-[calc(100vh-6.5rem)] min-h-[520px]">
            <ResumePreview ref={documentRef} data={data} template={record.template} />
          </div>
        </div>
      </div>
    </>
  );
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
