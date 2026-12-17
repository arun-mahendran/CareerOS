import { QueryClient } from "@tanstack/react-query";
import { Fragment } from "react";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { routeTree } from "@/routeTree.gen";
import { auth } from "@/services/backend";
import { tokens } from "@/services/api";

vi.hoisted(() => vi.stubEnv("VITE_API_URL", "https://api.example.test"));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/integrations/lovable/index", () => ({ lovable: {} }));

type TestSkill = { skill: string; level: number; source: string; updated_at: string };
type AnalysisItem = { skill: string; category: string; current_level: number; required_level: number | null; level_basis: "UNSPECIFIED" | "LISTING"; importance: string; state: string };
type AnalysisResponse = { id: string; target_type: string; target_role: string | null; job_id: string; created_at: string; estimated_hours: number; strong: AnalysisItem[]; partial: AnalysisItem[]; missing: AnalysisItem[] };

const skills: TestSkill[] = [
  { skill: "React", level: 3, source: "assessment", updated_at: "2026-12-01T00:00:00Z" },
];
const calls: string[] = [];
let savedSkills: TestSkill[];
let queryClient: QueryClient;
let insufficientRequirements: boolean;
let analysisResult: AnalysisResponse;
let subscriptionPlan: "FREE" | "PREMIUM";

const liveJob = {
  id: "job-1", slug: "mobile-engineer", title: "Mobile Engineer", company_id: "company-1", company: "Example Co",
  location: "Remote", work_mode: "Remote", level: "Mid", salary: null, description: "React and React Native experience.",
  requirements: ["Build mobile features"], skills: [], posted_at: "2026-12-01T00:00:00Z", posted_at_known: true,
  updated_at: null, first_seen_at: "2026-12-01T00:00:00Z", employment_type: null, department: null, is_new: false,
  source: { key: "example", name: "Example", kind: "ATS", is_demo: false }, official_url: "https://example.test/job",
  apply_url: "https://example.test/apply", status: "ACTIVE", saved: false,
};

const analysis: AnalysisResponse = {
  id: "analysis-1", target_type: "JOB", target_role: null, job_id: "job-1", created_at: "2026-12-01T00:00:00Z", estimated_hours: 0,
  strong: [{ skill: "React", category: "Frameworks", current_level: 75, required_level: null, level_basis: "UNSPECIFIED", importance: "UNSPECIFIED", state: "STRONG" }],
  partial: [],
  missing: [{ skill: "React Native", category: "Frameworks", current_level: 0, required_level: null, level_basis: "UNSPECIFIED", importance: "UNSPECIFIED", state: "MISSING" }],
};

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  savedSkills = skills.map((skill) => ({ ...skill }));
  insufficientRequirements = false;
  analysisResult = analysis;
  subscriptionPlan = "PREMIUM";
  calls.length = 0;
  auth.invalidate();
  tokens.set("test-access", "test-refresh");
  vi.spyOn(toast, "success").mockReturnValue(1);
  vi.spyOn(toast, "error").mockReturnValue(2);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("fetch", async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = input instanceof Request ? input.url : String(input);
    const path = new URL(url).pathname;
    const method = init.method ?? "GET";
    calls.push(`${method} ${path}`);
    if (path === "/auth/me") return Response.json({ id: "candidate-1", email: "test@example.test", full_name: "Test", role: "CANDIDATE", avatar_url: null, target_role: "Frontend Engineer", onboarded: true });
    if (path === "/system/maintenance") return Response.json({ enabled: false, message: null, estimated_return_at: null, support_email: null });
    if (path === "/subscription/status") return Response.json({ plan: subscriptionPlan, current_period_end: "2099-01-01T00:00:00Z" });
    if (path === "/jobs/job-1") return Response.json(liveJob);
    if (path === "/companies") return Response.json([]);
    if (path === "/skill-gaps/analyze") return insufficientRequirements
      ? Response.json({ error: { status: 422, message: "Insufficient requirements" } }, { status: 422 })
      : Response.json(analysisResult);
    if (path === "/data/user_skills" && method === "PUT") {
      const body = JSON.parse(String(init.body)) as { rows: TestSkill[] };
      const byName = new Map(savedSkills.map((skill) => [skill.skill.toLowerCase(), skill]));
      body.rows.forEach((skill) => byName.set(skill.skill.toLowerCase(), { ...skill }));
      savedSkills = Array.from(byName.values());
      return Response.json(body.rows);
    }
    if (path === "/data/user_skills") return Response.json(savedSkills);
    if (path === "/data/roadmap_preferences") return Response.json([]);
    if (path === "/notifications/unread-count") return Response.json({ count: 0 });
    return Response.json([]);
  });
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  tokens.clear();
  auth.invalidate();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function renderSkills(path = "/skills?job=job-1") {
  Object.assign(routeTree.options, { shellComponent: Fragment });
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  return render(<RouterProvider router={router} />);
}

describe("job-specific skills inventory", () => {
  it("keeps job-specific analysis gated for free accounts", async () => {
    subscriptionPlan = "FREE";
    renderSkills();

    const jobMode = await screen.findByRole("button", { name: "Job-Specific Analysis, Premium" });
    expect(jobMode).toBeVisible();
    fireEvent.click(jobMode);
    expect(await screen.findByRole("heading", { name: "Unlock Job-Specific Analysis" })).toBeVisible();
    expect(calls.some((call) => call === "POST /skill-gaps/analyze")).toBe(false);
  });

  it("renders all extracted skills in backend-provided categories and filters/searches the same items", async () => {
    renderSkills();

    expect(await screen.findByRole("heading", { name: "Skill Gap Analysis" })).toBeVisible();
    expect(screen.getByText("Identify skill gaps and focus on what matters for your next role.")).toBeVisible();
    expect(await screen.findByRole("button", { name: "Skill present (1)" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Not assessed (1)" })).toBeVisible();
    expect(screen.getByRole("columnheader", { name: "Target proficiency" })).toBeVisible();
    expect(screen.getByText("React")).toBeVisible();
    expect(screen.getByText("React Native")).toBeVisible();

    const category = screen.getByRole("button", { name: "Frameworks 2 skills" });
    expect(category).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(category);
    expect(category).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "React" })).not.toBeInTheDocument();
    fireEvent.click(category);

    fireEvent.click(screen.getByRole("button", { name: "Skill present (1)" }));
    expect(screen.getByText("React")).toBeVisible();
    expect(screen.queryByText("React Native")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Not assessed (1)" }));
    expect(screen.getByText("React Native")).toBeVisible();
    expect(screen.queryByText("React")).not.toBeInTheDocument();

    fireEvent.change(screen.getByRole("textbox", { name: "Search skills" }), { target: { value: "React" } });
    expect(screen.getByText("React Native")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "All (2)" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Search skills" }), { target: { value: "native" } });
    expect(screen.getByText("React Native")).toBeVisible();
    expect(screen.queryByText("React")).not.toBeInTheDocument();
  });

  it("prefills saved ratings, keeps them intact while rating another skill, and refreshes the inventory", async () => {
    renderSkills();
    fireEvent.click(await screen.findByRole("button", { name: "Rate my skills" }));

    const dialog = await screen.findByRole("dialog");
    const selects = within(dialog).getAllByRole("combobox");
    expect(selects[0]).toHaveValue("3");
    expect(selects[1]).toHaveValue("");
    expect(within(dialog).getAllByText("Target proficiency not specified · Unspecified")).toHaveLength(2);

    fireEvent.change(selects[1]!, { target: { value: "2" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save skills" }));

    await waitFor(() => expect(calls).toContain("PUT /data/user_skills"));
    expect(savedSkills).toEqual(expect.arrayContaining([
      expect.objectContaining({ skill: "React", level: 3 }),
      expect.objectContaining({ skill: "React Native", level: 2 }),
    ]));
    expect(await screen.findByRole("button", { name: "Skill present (2)" })).toBeVisible();
    expect(screen.getByText("Intermediate")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Reassess skills" }));
    const reopenedDialog = await screen.findByRole("dialog");
    const updatedSelects = within(reopenedDialog).getAllByRole("combobox");
    expect(updatedSelects[0]).toHaveValue("3");
    expect(updatedSelects[1]).toHaveValue("2");
  });

  it("counts matched, explicitly missing, and unassessed skills as exclusive buckets", async () => {
    savedSkills = [
      ...skills,
      { skill: "React Native", level: 0, source: "self", updated_at: "2026-12-01T00:00:00Z" },
    ];
    analysisResult = {
      ...analysis,
      partial: [{ skill: "TypeScript", category: "Core", current_level: 0, required_level: null, level_basis: "UNSPECIFIED", importance: "UNSPECIFIED", state: "MISSING" }],
      missing: [{ ...analysis.missing[0]!, required_level: 75, level_basis: "LISTING", importance: "REQUIRED" }],
    };
    renderSkills();

    expect(await screen.findByText("Skills identified")).toBeVisible();
    const metrics = within(screen.getByRole("region", { name: "Analysis metrics" }));
    const labels = ["Skills identified", "Skills matched", "Missing skills", "Not assessed"];
    const cards = labels.map((label) => metrics.getByText(label).parentElement!);
    expect(labels.map((label) => metrics.getByText(label).textContent)).toEqual(labels);
    expect(cards.map((card) => card.children[1]?.textContent)).toEqual(["3", "1", "1", "1"]);
    expect(cards.map((card) => card.textContent)).toEqual([
      "Skills identified3Extracted requirements.",
      "Skills matched1Present in your profile.",
      "Missing skills1Confirmed skill gaps.",
      "Not assessed1Skills awaiting assessment.",
    ]);
    expect(cards[1]?.children[1]).toHaveClass("text-success");
    expect(cards[2]?.children[1]).toHaveClass("text-destructive");
    expect(cards[3]?.children[1]).toHaveClass("text-warning");
  });

  it("shows the insufficient-information state for a genuinely empty deterministic analysis", async () => {
    insufficientRequirements = true;
    renderSkills();

    expect(await screen.findByText("Insufficient job information")).toBeVisible();
    expect(screen.queryByRole("heading", { name: "All skills" })).not.toBeInTheDocument();
  });

  it("keeps role analysis available without a selected job", async () => {
    renderSkills("/skills");
    expect(await screen.findByText("Target role alignment")).toBeVisible();
    expect(screen.getByRole("progressbar", { name: "Target role alignment" })).toBeVisible();
    const roleSummary = within(screen.getByRole("region", { name: "Role requirements summary" }));
    expect(screen.getByText("Skill requirements")).toBeVisible();
    expect(screen.getByText("Last skill assessment")).toBeVisible();
    expect(roleSummary.getByRole("heading", { name: "Required skills (7)" })).toBeVisible();
    expect(roleSummary.getByRole("heading", { name: "Preferred skills (2)" })).toBeVisible();
    expect(roleSummary.getByText("React")).toBeVisible();
    expect(roleSummary.getByText("System Design")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Skills to focus on" })).toHaveClass("text-[22px]", "font-bold");
    expect(screen.getByRole("heading", { name: "Skill breakdown" })).toHaveClass("text-[22px]", "font-bold");
    expect(screen.getAllByText("Frontend Engineer").length).toBeGreaterThan(0);
    expect(calls.some((call) => call === "POST /skill-gaps/analyze")).toBe(false);
  });
});
