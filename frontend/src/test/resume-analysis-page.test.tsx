import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Route } from "@/routes/_authenticated/resumes.optimizer.$resumeId";
import { emptyResume } from "@/lib/resume/model";
import { ai, type ResumeAnalysisReport, type SubscriptionStatus } from "@/services/backend";
import { createResume, type ResumeRecord } from "@/lib/resume/service";
import { exportPdf } from "@/lib/resume/export";

const state = vi.hoisted(() => ({ navigate: vi.fn(), resumeId: "original" }));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  useNavigate: () => state.navigate,
}));
vi.mock("@/services/backend", () => ({
  USE_API: true,
  ai: { latestResumeAnalysis: vi.fn(), analyzeResume: vi.fn() },
}));
vi.mock("@/lib/resume/export", () => ({ exportPdf: vi.fn(async () => {}) }));
vi.mock("@/lib/resume/service", () => ({
  resumesQuery: { queryKey: ["resumes"], queryFn: () => Promise.resolve(records) },
  createResume: vi.fn(),
}));
vi.mock("@/lib/job-catalog", () => ({
  jobCatalogQuery: { queryKey: ["jobs"], queryFn: async () => ({ jobs: [] }) },
}));
vi.mock("@/lib/subscription", () => ({
  subscriptionStatusQuery: { queryKey: ["subscription"], queryFn: () => Promise.resolve(access) },
}));

let access: SubscriptionStatus;
let records: ResumeRecord[];
let client: QueryClient;
const report: ResumeAnalysisReport = {
  ok: true,
  analysis_id: "analysis-1",
  created_at: "2026-12-01T00:00:00Z",
  credit_consumed: false,
  score: 20,
  checks: [{ criterion: "Summary", passed: true, points: 20, detail: "Summary present" }],
  suggestions: [
    {
      section: "summary",
      original: "Saved summary",
      suggested: "Clearer saved summary",
      reason: "Improve clarity",
    },
  ],
  readability_feedback: [],
  covered_keywords: [],
  missing_keywords: [],
  job_description_provided: false,
  note: "Structure only",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(Route, "useParams").mockImplementation(() => ({ resumeId: state.resumeId }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  // No provider, payment or email calls are permitted in these UI tests.
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.reject(new Error("Unexpected network request"))),
  );
  state.resumeId = "original";
  const data = { ...emptyResume(), summary: "Saved summary" };
  records = [
    {
      id: "original",
      title: "My resume",
      target_role: "Engineer",
      target_job_id: null,
      template: "ats",
      data,
      updated_at: "2026-12-01",
    },
    {
      id: "optimized",
      title: "My resume",
      target_role: "Engineer",
      target_job_id: null,
      template: "ats",
      updated_at: "2026-12-02",
      data: {
        ...data,
        summary: "Clearer saved summary",
        studio: {
          sourceResumeId: "original",
          previousResumeId: "original",
          version: 2,
          changes: report.suggestions,
        },
      },
    },
  ];
  access = {
    plan: "PREMIUM",
    subscription_status: "ACTIVE",
    total_free_credits: 3,
    used_free_credits: 0,
    reserved_free_credits: 0,
    remaining_free_credits: 3,
    analysis_allowed: true,
    upgrade_required: false,
    current_period_end: null,
  };
  vi.mocked(ai.latestResumeAnalysis).mockResolvedValue({ analysis: report });
  vi.mocked(ai.analyzeResume).mockResolvedValue(report);
  vi.mocked(createResume).mockResolvedValue(records[1]!);
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  sessionStorage.setItem("careeros-upgrade-prompt-dismissed", "true");
});

afterEach(() => {
  cleanup();
  client.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function page() {
  const Page = Route.options.component!;
  return render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
}

async function ready() {
  page();
  await screen.findByText("Analysis complete");
}

function section(value: string) {
  fireEvent.change(screen.getByRole("combobox", { name: "Analysis section" }), {
    target: { value },
  });
}

it("loads saved analysis once and preserves versions and PDF export while switching sections", async () => {
  await ready();
  const pages = screen.getByRole("region", { name: "Resume document pages" });
  section("history");
  expect(screen.getByText("Original resume")).toBeInTheDocument();
  expect(screen.getByText("1 accepted change")).toBeInTheDocument();
  section("recommendations");
  expect(screen.getByRole("region", { name: "Resume document pages" })).toBe(pages);
  expect(ai.latestResumeAnalysis).toHaveBeenCalledTimes(1);
  expect(ai.analyzeResume).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
  await waitFor(() => expect(exportPdf).toHaveBeenCalledTimes(1));
  expect(vi.mocked(exportPdf).mock.calls[0]![0].querySelector(".rd-page")).toBeTruthy();
  fireEvent.change(screen.getByRole("combobox", { name: "Resume version" }), {
    target: { value: "optimized" },
  });
  expect(state.navigate).toHaveBeenCalledWith({
    to: "/resumes/optimizer/$resumeId",
    params: { resumeId: "optimized" },
  });
});

it("saves accepted edited wording as a separate version and preserves the original", async () => {
  await ready();
  section("recommendations");
  fireEvent.change(screen.getByRole("textbox", { name: "Suggested improvement" }), {
    target: { value: "My reviewed summary" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Accept" }));
  fireEvent.click(screen.getByRole("button", { name: "Save 1 accepted change" }));
  await waitFor(() => expect(createResume).toHaveBeenCalledTimes(1));
  expect(vi.mocked(createResume).mock.calls[0]![0].data).toMatchObject({
    summary: "My reviewed summary",
    studio: { sourceResumeId: "original", previousResumeId: "original", version: 3 },
  });
  expect(records[0]!.data!.summary).toBe("Saved summary");
});

it.each(["FREE", "PREMIUM"] as const)(
  "allows a single re-analysis with valid %s access",
  async (plan) => {
    access.plan = plan;
    let finish: (value: ResumeAnalysisReport) => void = () => {};
    vi.mocked(ai.analyzeResume).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Re-analyze" }));
    expect(await screen.findByRole("button", { name: "Analyzing…" })).toBeDisabled();
    expect(ai.analyzeResume).toHaveBeenCalledTimes(1);
    finish(report);
    await waitFor(() => expect(screen.getByRole("button", { name: "Re-analyze" })).toBeEnabled());
  },
);

it("keeps past results and editing accessible when free analyses are exhausted", async () => {
  access = {
    ...access,
    plan: "FREE",
    remaining_free_credits: 0,
    used_free_credits: 3,
    analysis_allowed: false,
    upgrade_required: true,
  };
  await ready();
  expect(screen.getByRole("button", { name: "Re-analyze" })).toBeDisabled();
  section("recommendations");
  expect(screen.getByRole("button", { name: "Accept" })).toBeEnabled();
  expect(ai.analyzeResume).not.toHaveBeenCalled();
});

it("uses the accessible settings dialog and submits the entered description", async () => {
  await ready();
  fireEvent.click(screen.getByRole("button", { name: "Analysis settings" }));
  expect(screen.getByRole("dialog", { name: "Analysis settings" })).toBeInTheDocument();
  fireEvent.change(screen.getByRole("textbox", { name: "Or paste a job description" }), {
    target: { value: "Role needs React and TypeScript." },
  });
  fireEvent.click(screen.getByRole("button", { name: "Analyze my resume" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(ai.analyzeResume).toHaveBeenCalledWith(
    expect.objectContaining({
      resume_id: "original",
      job_description: "Role needs React and TypeScript.",
    }),
  );
});

it("retains saved results after a failed re-analysis", async () => {
  vi.mocked(ai.analyzeResume).mockRejectedValue(new Error("Analysis temporarily unavailable"));
  await ready();
  fireEvent.click(screen.getByRole("button", { name: "Re-analyze" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Analysis temporarily unavailable");
  expect(screen.getByText("Analysis complete")).toBeInTheDocument();
  expect(screen.getByText("20%")).toBeInTheDocument();
});

it("reserves loading space and keeps history accessible while the saved report loads", async () => {
  vi.mocked(ai.latestResumeAnalysis).mockReturnValue(new Promise(() => {}));
  page();
  expect(screen.getByRole("status", { name: "Loading resume workspace" })).toBeInTheDocument();
  expect(await screen.findByText("Loading saved analysis…")).toBeInTheDocument();
  section("history");
  expect(screen.getByText("Original resume")).toBeInTheDocument();
  expect(screen.getAllByText("Not analyzed yet").length).toBeGreaterThanOrEqual(4);
});
