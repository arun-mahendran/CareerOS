import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CompanyInsightDistribution } from "@/components/company-insight-distribution";
import type { InsightDistribution } from "@/services/backend";

const distribution = (overrides: Partial<InsightDistribution> = {}): InsightDistribution => ({
  items: [
    { name: "Full-time", count: 3 },
    { name: "Unknown", count: 1 },
  ],
  known: 3,
  total: 4,
  ...overrides,
});

describe("Company insight distributions", () => {
  it("shows response counts and percentages of all open positions", () => {
    render(<CompanyInsightDistribution title="Work arrangements" data={distribution()} />);

    expect(screen.getByText("Full-time")).toBeInTheDocument();
    expect(screen.getByText("3 jobs")).toBeInTheDocument();
    expect(screen.getByText("75%")).toBeInTheDocument();
    expect(screen.getByText("Not specified")).toBeInTheDocument();
    expect(screen.getByText("25%")).toBeInTheDocument();
    expect(screen.getByText("Specified for 3 of 4 open positions")).toBeInTheDocument();
  });

  it("explains missing employment type metadata and still shows its distribution", () => {
    render(
      <CompanyInsightDistribution
        title="Employment types"
        data={distribution({ items: [{ name: "Unknown", count: 4 }], known: 0 })}
        explainMissingEmploymentTypes
      />,
    );

    expect(screen.getByText("Not specified")).toBeInTheDocument();
    expect(screen.getByText("100%")).toBeInTheDocument();
    expect(
      screen.getByText(
        "No employment type information is available; all 4 open positions are not specified.",
      ),
    ).toBeInTheDocument();
  });

  it("shows a compact empty state when there are no eligible positions", () => {
    render(
      <CompanyInsightDistribution
        title="Employment types"
        data={distribution({ items: [], known: 0, total: 0 })}
      />,
    );

    expect(screen.getByText("No active positions to analyze.")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });
});
