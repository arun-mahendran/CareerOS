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

const skills = [
  { skill: "React", level: 3, source: "assessment", updated_at: "2026-12-01T00:00:00Z" },
];
const calls: string[] = [];
let savedSkills: typeof skills;
let queryClient: QueryClient;
let insufficientRequirements: boolean;

const liveJob = {
  id: "job-1", slug: "mobile-engineer", title: "Mobile Engineer", company_id: "company-1", company: "Example Co",
  location: "Remote", work_mode: "Remote", level: "Mid", salary: null, description: "React and React Native experience.",
  requirements: ["Build mobile features"], skills: [], posted_at: "2026-12-01T00:00:00Z", posted_at_known: true,
  updated_at: null, first_seen_at: "2026-12-01T00:00:00Z", employment_type: null, department: null, is_new: false,
  source: { key: "example", name: "Example", kind: "ATS", is_demo: false }, official_url: "https://example.test/job",
  apply_url: "https://example.test/apply", status: "ACTIVE", saved: false,
};

const analysis = {
  id: "analysis-1", target_type: "JOB", target_role: null, job_id: "job-1", created_at: "2026-12-01T00:00:00Z", estimated_hours: 0,
  strong: [{ skill: "React", category: "Frameworks", current_level: 75, required_level: null, level_basis: "UNSPECIFIED", importance: "UNSPECIFIED", state: "STRONG" }],
  partial: [],
  missing: [{ skill: "React Native", category: "Frameworks", current_level: 0, required_level: null, level_basis: "UNSPECIFIED", importance: "UNSPECIFIED", state: "MISSING" }],
};

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  savedSkills = skills.map((skill) => ({ ...skill }));
  insufficientRequirements = false;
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
    if (path === "/subscription/status") return Response.json({ plan: "PREMIUM", current_period_end: "2099-01-01T00:00:00Z" });
    if (path === "/jobs/job-1") return Response.json(liveJob);
    if (path === "/companies") return Response.json([]);
    if (path === "/skill-gaps/analyze") return insufficientRequirements
      ? Response.json({ error: { status: 422, message: "Insufficient requirements" } }, { status: 422 })
      : Response.json(analysis);
    if (path === "/data/user_skills" && method === "PUT") {
      const body = JSON.parse(String(init.body)) as { rows: typeof skills };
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
  it("renders all extracted skills in backend-provided categories and filters/searches the same items", async () => {
    renderSkills();

    expect(await screen.findByRole("button", { name: "Skill present (1)" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Not assessed (1)" })).toBeVisible();
    expect(screen.getByText("React")).toBeVisible();
    expect(screen.getByText("React Native")).toBeVisible();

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

  it("shows the insufficient-information state for a genuinely empty deterministic analysis", async () => {
    insufficientRequirements = true;
    renderSkills();

    expect(await screen.findByText("Insufficient job information")).toBeVisible();
    expect(screen.queryByRole("heading", { name: "All skills" })).not.toBeInTheDocument();
  });

  it("keeps role analysis available without a selected job", async () => {
    renderSkills("/skills");
    expect(await screen.findByText("Target role alignment")).toBeVisible();
    expect(screen.getAllByText("Frontend Engineer").length).toBeGreaterThan(0);
    expect(calls.some((call) => call === "POST /skill-gaps/analyze")).toBe(false);
  });
});
