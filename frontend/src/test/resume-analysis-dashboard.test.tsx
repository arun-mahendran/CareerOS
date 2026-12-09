import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AnalysisDashboard } from "@/routes/_authenticated/resumes.optimizer.$resumeId";
import { emptyResume } from "@/lib/resume/model";

afterEach(cleanup);

const analysis = {
  ok: true as const,
  analysis_id: "analysis-1",
  created_at: "2026-01-01T00:00:00Z",
  credit_consumed: true,
  score: 60,
  note: "CareerOS structural readiness rubric only.",
  checks: [
    {
      criterion: "Contact details",
      passed: true,
      points: 20,
      detail: "Contact details are present.",
    },
    {
      criterion: "Professional summary",
      passed: false,
      points: 20,
      detail: "Add a professional summary.",
    },
    {
      criterion: "Experience or projects",
      passed: true,
      points: 20,
      detail: "Experience is included.",
    },
    { criterion: "Education", passed: true, points: 20, detail: "Education is included." },
    { criterion: "Skills", passed: false, points: 20, detail: "Add skills." },
  ],
  suggestions: [
    {
      section: "Professional Summary",
      original: "A short source summary.",
      suggested: "A clearer source summary.",
      reason: "This makes the summary easier to scan.",
    },
  ],
  readability_feedback: ["Use shorter sentences."],
  covered_keywords: ["React"],
  missing_keywords: ["TypeScript"],
  job_description_provided: true,
};

function renderDashboard() {
  const onDecision = vi.fn();
  const onDraftChange = vi.fn();
  const onSave = vi.fn();
  render(
    <AnalysisDashboard
      analysis={analysis}
      data={emptyResume()}
      selectedJobTitle="Frontend Engineer"
      decisions={{}}
      drafts={{ 0: analysis.suggestions[0]!.suggested }}
      acceptedCount={0}
      savePending={false}
      onDecision={onDecision}
      onDraftChange={onDraftChange}
      onSave={onSave}
    />,
  );
  return { onDecision, onDraftChange, onSave };
}

function selectTab(name: string | RegExp) {
  fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });
}

describe("Resume analysis dashboard", () => {
  it("switches analysis tabs and expands ATS check details", () => {
    renderDashboard();

    selectTab("ATS Analysis");
    expect(screen.getByText("Readability feedback")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Contact details/ }));
    expect(screen.getByText("Contact details are present.")).toBeInTheDocument();

    selectTab("Skills Analysis");
    expect(screen.getByText("Matched skills")).toBeInTheDocument();
    expect(screen.getByText("Partially matched skills")).toBeInTheDocument();

    selectTab("Content Review");
    fireEvent.click(screen.getByRole("button", { name: /Professional Summary/ }));
    expect(screen.getByText("A short source summary.")).toBeInTheDocument();
    expect(screen.getByText("This makes the summary easier to scan.")).toBeInTheDocument();
  });

  it("exposes individual recommendation decisions without changing the source", () => {
    const { onDecision } = renderDashboard();

    selectTab(/Recommendations/);
    expect(screen.getByText("Priority not provided")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));

    expect(onDecision).toHaveBeenCalledWith(0, "accepted");
    expect(screen.getByText(/Source resume preserved/)).toBeInTheDocument();
  });
});
