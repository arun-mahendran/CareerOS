import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState, type ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  AnalysisDashboard,
  AnalysisSummary,
} from "@/routes/_authenticated/resumes.optimizer.$resumeId";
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

function renderDashboard(overrides: Partial<ComponentProps<typeof AnalysisDashboard>> = {}) {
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
      versionHistory={<p>Saved original and optimized versions</p>}
      {...overrides}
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
    expect(screen.getByText("Needs review")).toBeInTheDocument();
    expect(screen.getByText("This makes the summary easier to scan.")).toBeInTheDocument();
    expect(screen.queryByText(/Priority/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));

    expect(onDecision).toHaveBeenCalledWith(0, "accepted");
    expect(screen.getByText(/Source resume preserved/)).toBeInTheDocument();
  });

  it("shows only the selected section through the compact selector, including history", () => {
    renderDashboard();
    fireEvent.change(screen.getByRole("combobox", { name: "Analysis section" }), {
      target: { value: "history" },
    });
    expect(screen.getByText("Saved original and optimized versions")).toBeInTheDocument();
    expect(screen.queryByText("Key strengths")).not.toBeInTheDocument();
    expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
    selectTab("Overview");
    expect(screen.queryByText("Saved original and optimized versions")).not.toBeInTheDocument();
  });

  it("keeps version history available before analysis", () => {
    renderDashboard({ analysis: null, emptyState: <p>Configure your first analysis</p> });
    expect(screen.getByText("Configure your first analysis")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Recommendations" })).toBeDisabled();
    selectTab("Version History");
    expect(screen.getByText("Saved original and optimized versions")).toBeInTheDocument();
  });

  it("reports structural scores and leaves unavailable keyword coverage unscored", () => {
    const { rerender } = render(
      <AnalysisSummary analysis={{ ...analysis, job_description_provided: false }} />,
    );
    const metrics = screen.getAllByRole("article");
    expect(within(metrics[0]!).getByText("Structural completeness")).toBeInTheDocument();
    expect(within(metrics[0]!).getByText(/not an employer ATS score/)).toBeInTheDocument();
    expect(within(metrics[1]!).getByText("—")).toBeInTheDocument();
    rerender(
      <AnalysisSummary analysis={{ ...analysis, covered_keywords: [], missing_keywords: [] }} />,
    );
    expect(screen.queryByText("0%")).not.toBeInTheDocument();
    rerender(<AnalysisSummary analysis={analysis} />);
    expect(screen.getByText("50%")).toBeInTheDocument();
    rerender(<AnalysisSummary analysis={null} />);
    expect(screen.getAllByText("Not analyzed yet")).toHaveLength(4);
  });

  it("does not show a keyword percentage without a job description", () => {
    renderDashboard({ analysis: { ...analysis, job_description_provided: false } });
    selectTab("Skills Analysis");
    expect(screen.queryByText(/% matched/)).not.toBeInTheDocument();
    expect(screen.getByText(/Add a job description and analyze again/)).toBeInTheDocument();
  });

  it("retains edited recommendations and decisions across sections and saves only after acceptance", () => {
    const onSave = vi.fn();
    function Review() {
      const [decisions, setDecisions] = useState<Record<number, "accepted" | "rejected">>({});
      const [drafts, setDrafts] = useState({ 0: analysis.suggestions[0]!.suggested });
      return (
        <AnalysisDashboard
          analysis={analysis}
          data={emptyResume()}
          decisions={decisions}
          drafts={drafts}
          acceptedCount={Object.values(decisions).filter((value) => value === "accepted").length}
          savePending={false}
          onDecision={(index, decision) => setDecisions({ ...decisions, [index]: decision })}
          onDraftChange={(index, value) => setDrafts({ ...drafts, [index]: value })}
          onSave={onSave}
        />
      );
    }
    render(<Review />);
    selectTab("Recommendations");
    expect(screen.getByRole("button", { name: "Save as new version" })).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", { name: "Suggested improvement" }), {
      target: { value: "Reviewed wording" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.getByText("Dismissed")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    selectTab("Overview");
    selectTab("Recommendations");
    expect(screen.getByRole("textbox")).toHaveValue("Reviewed wording");
    expect(screen.getByText("Accepted")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save 1 accepted change" }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(analysis.suggestions[0]!.original).toBe("A short source summary.");
  });

  it("blocks accepting suggestions with no exact source and reports save failures", () => {
    renderDashboard({
      analysis: { ...analysis, suggestions: [{ ...analysis.suggestions[0]!, original: "" }] },
      saveError: "Save unavailable",
    });
    selectTab("Recommendations");
    expect(screen.getByRole("button", { name: "Accept" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("Save unavailable");
  });
});
