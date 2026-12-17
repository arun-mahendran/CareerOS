import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CompanyAtAGlance } from "@/components/company-at-a-glance";
import type { CompanyRecord } from "@/services/backend";

const company = (overrides: Partial<CompanyRecord> = {}): CompanyRecord => ({
  id: "company-1",
  slug: "northstar",
  name: "Northstar",
  industry: null,
  headquarters: null,
  size: null,
  description: null,
  website_url: null,
  careers_url: null,
  logo_url: null,
  active_jobs: 0,
  followed: false,
  ...overrides,
});

describe("Company at a glance", () => {
  it("shows complete company metadata and current verified hiring data", () => {
    render(
      <CompanyAtAGlance
        company={company({
          industry: "Technology",
          headquarters: "Toronto, Canada",
          size: "1,000–5,000 employees",
          description: "Builds tools for modern teams.",
          website_url: "https://northstar.example",
          careers_url: "https://northstar.example/careers",
        })}
        openPositions={7}
        verifiedPostingCoverage={5}
        lastSuccessfulSync="2 hours ago"
        jobSources={["Greenhouse"]}
      />,
    );

    expect(screen.getByRole("heading", { name: "Company at a glance" })).toBeInTheDocument();
    expect(screen.getByText("Builds tools for modern teams.")).toBeInTheDocument();
    expect(screen.getByText("Technology")).toBeInTheDocument();
    expect(screen.getByText("Toronto, Canada")).toBeInTheDocument();
    expect(screen.getByText("1,000–5,000 employees")).toBeInTheDocument();
    expect(screen.getByText("Actively hiring")).toBeInTheDocument();
    expect(screen.getByText("Greenhouse")).toBeInTheDocument();
    expect(screen.getByText("5 of 7 positions (71%)")).toBeInTheDocument();
    expect(screen.getByText("2 hours ago")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /northstar\.example$/ })).toHaveAttribute(
      "href",
      "https://northstar.example",
    );
    expect(screen.getByRole("link", { name: /northstar\.example\/careers/ })).toHaveAttribute(
      "href",
      "https://northstar.example/careers",
    );
  });

  it("hides unavailable metadata and still provides live source and hiring signals", () => {
    render(
      <CompanyAtAGlance
        company={company({ industry: "Not specified", headquarters: "Unknown", size: "N/A" })}
        openPositions={3}
        verifiedPostingCoverage={0}
        lastSuccessfulSync={null}
        jobSources={["Ashby"]}
      />,
    );

    expect(screen.getByText("Actively hiring")).toBeInTheDocument();
    expect(screen.getByText("Ashby")).toBeInTheDocument();
    expect(screen.getByText("0 of 3 positions (0%)")).toBeInTheDocument();
    expect(screen.queryByText("Industry")).not.toBeInTheDocument();
    expect(screen.queryByText("Headquarters")).not.toBeInTheDocument();
    expect(screen.queryByText("Company size")).not.toBeInTheDocument();
    expect(screen.queryByText("Company description")).not.toBeInTheDocument();
    expect(screen.queryByText("Last successful synchronization")).not.toBeInTheDocument();
    expect(
      screen.queryByText(/No additional company overview is available/),
    ).not.toBeInTheDocument();
  });

  it("shows the actual no-openings state and omits inapplicable date coverage", () => {
    render(
      <CompanyAtAGlance
        company={company()}
        openPositions={0}
        verifiedPostingCoverage={0}
        lastSuccessfulSync={null}
        jobSources={[]}
      />,
    );

    expect(screen.getByText("No current openings")).toBeInTheDocument();
    expect(screen.queryByText("Verified posting date coverage")).not.toBeInTheDocument();
  });
});
