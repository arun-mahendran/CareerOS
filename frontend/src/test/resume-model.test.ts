import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  buildResumeAnalysisPayload,
  jobDescriptionForAnalysis,
  MAX_ANALYSIS_JOB_DESCRIPTION_LENGTH,
  MAX_ANALYSIS_ROLE_LENGTH,
  resumeExceedsAnalysisLimit,
} from "@/lib/resume/analysis";
import { atsReadiness, emptyResume, normalize } from "@/lib/resume/model";
import {
  buildResumeVersionHistory,
  nextResumeVersion,
  resumeVersionTitle,
} from "@/lib/resume/versions";
import {
  paginateResumeContent,
  RESUME_PAGE_HEIGHT,
  type MeasuredResumeBlock,
  type ResumeMeasurements,
} from "@/lib/resume/pagination";
import { ResumeDocument } from "@/components/resume/resume-document";

const measuredBlocks = (heights: number[]): MeasuredResumeBlock[] =>
  heights.map((height, index) => ({
    id: `block-${index}`,
    height,
    gapBefore: index ? 10 : 0,
  }));

const measurements = (heights: number[]): ResumeMeasurements => ({
  pageContentHeight: RESUME_PAGE_HEIGHT - 100,
  headerHeight: 100,
  sections: [
    {
      key: "summary",
      leadingHeight: 100,
      blocks: measuredBlocks(heights),
    },
  ],
});

describe("imported resume source text", () => {
  it("survives normalization so uncertain extracted content remains reviewable", () => {
    const data = normalize({ ...emptyResume(), imported_unmapped: "Original source line" }, emptyResume());
    expect(data.imported_unmapped).toBe("Original source line");
  });
});

describe("resume version history", () => {
  it("numbers duplicate stored versions chronologically and allocates the next family version", () => {
    const records = [
      {
        id: "latest",
        title: "Resume · v2",
        updated_at: "2026-03-03",
        data: { studio: { sourceResumeId: "source", version: 2 } },
      },
      { id: "source", title: "Resume", updated_at: "2026-03-01", data: null },
      {
        id: "earlier",
        title: "Resume · v2",
        updated_at: "2026-03-02",
        data: { studio: { sourceResumeId: "source", version: 2 } },
      },
    ];

    const history = buildResumeVersionHistory(records, "source");

    expect(history.map(({ record, version }) => [record.id, version])).toEqual([
      ["source", null],
      ["earlier", 2],
      ["latest", 3],
    ]);
    expect(nextResumeVersion(history)).toBe(4);
    expect(resumeVersionTitle("Resume · v2", 3)).toBe("Resume · v3");
  });
});

describe("atsReadiness", () => {
  it("reports an empty resume as zero with five transparent checks", () => {
    const report = atsReadiness(emptyResume());

    expect(report.score).toBe(0);
    expect(report.checks).toHaveLength(5);
    expect(report.checks.every((check) => !check.passed)).toBe(true);
  });

  describe("resume preview pagination", () => {
    it("renders only blocks assigned to each page", () => {
      const resume = emptyResume({ name: "Ari" });
      resume.summary = "Summary belongs only on page one.";
      resume.projects.push({
        id: "p1",
        name: "Project on page two",
        description: "",
        tech: "",
        repo: "",
        demo: "",
        bullets: [],
      });

      const firstPage = renderToStaticMarkup(
        createElement(ResumeDocument, {
          data: resume,
          template: "ats",
          page: {
            showHeader: true,
            sections: [{ key: "summary", blocks: [{ id: "summary" }] }],
          },
        }),
      );
      const secondPage = renderToStaticMarkup(
        createElement(ResumeDocument, {
          data: resume,
          template: "ats",
          page: {
            showHeader: false,
            sections: [
              {
                key: "projects",
                blocks: [{ id: "project:p1:heading" }],
              },
            ],
          },
        }),
      );

      expect(firstPage).toContain("Summary belongs only on page one.");
      expect(firstPage).not.toContain("Project on page two");
      expect(secondPage).toContain("Project on page two");
      expect(secondPage).not.toContain("Summary belongs only on page one.");
    });

    it("keeps short content on one A4 page", () => {
      const pages = paginateResumeContent(measurements([200, 200, 200]));

      expect(pages).toHaveLength(1);
      expect(pages[0]?.sections[0]?.blocks.map((block) => block.id)).toEqual([
        "block-0",
        "block-1",
        "block-2",
      ]);
    });

    it("moves overflow blocks to another page without duplicating them", () => {
      const pages = paginateResumeContent(measurements([600, 300]));

      expect(pages).toHaveLength(2);
      expect(
        pages.flatMap((page) =>
          page.sections.flatMap((section) => section.blocks.map((block) => block.id)),
        ),
      ).toEqual(["block-0", "block-1"]);
      expect(pages[1]?.sections[0]?.key).toBe("summary");
    });

    it("creates three pages for extensive content and removes pages when content shrinks", () => {
      expect(paginateResumeContent(measurements([600, 600, 600]))).toHaveLength(3);
      expect(paginateResumeContent(measurements([200]))).toHaveLength(1);
    });

    it("keeps a record heading with its first following block when possible", () => {
      const pages = paginateResumeContent({
        pageContentHeight: 1000,
        headerHeight: 100,
        sections: [
          {
            key: "experience",
            leadingHeight: 100,
            blocks: [
              { id: "previous", height: 600, gapBefore: 0 },
              { id: "role", height: 100, gapBefore: 10, keepWithNext: true },
              { id: "first-bullet", height: 200, gapBefore: 5 },
            ],
          },
        ],
      });

      expect(pages).toHaveLength(2);
      expect(pages[0]?.sections[0]?.blocks.map((block) => block.id)).toEqual(["previous"]);
      expect(pages[1]?.sections[0]?.blocks.map((block) => block.id)).toEqual([
        "role",
        "first-bullet",
      ]);
    });

    it("splits oversized text at measured line boundaries across pages", () => {
      const pages = paginateResumeContent({
        pageContentHeight: 1000,
        headerHeight: 100,
        sections: [
          {
            key: "summary",
            leadingHeight: 100,
            blocks: [
              {
                id: "long-summary",
                height: 1200,
                gapBefore: 0,
                fragments: [
                  { text: "first rendered chunk", height: 760 },
                  { text: "continued rendered chunk", height: 400 },
                ],
              },
            ],
          },
        ],
      });

      expect(pages).toHaveLength(2);
      expect(pages[0]?.sections[0]?.blocks).toEqual([
        { id: "long-summary", text: "first rendered chunk" },
      ]);
      expect(pages[1]?.sections[0]?.blocks).toEqual([
        { id: "long-summary", text: "continued rendered chunk", continuation: true },
      ]);
    });
  });

  describe("resume analysis payload", () => {
    it("limits job descriptions and roles and omits editor-only version metadata", () => {
      const resume = emptyResume();
      resume.studio = {
        sourceResumeId: "source",
        previousResumeId: "source",
        version: 2,
        changes: [],
      };
      const payload = buildResumeAnalysisPayload(resume, "r".repeat(200), "j".repeat(9000));

      expect(payload.payload.role).toHaveLength(MAX_ANALYSIS_ROLE_LENGTH);
      expect(payload.payload.job_description).toHaveLength(MAX_ANALYSIS_JOB_DESCRIPTION_LENGTH);
      expect(payload.resume).not.toHaveProperty("studio");
    });

    it("limits descriptions loaded from a job listing", () => {
      const description = jobDescriptionForAnalysis({
        about: "x".repeat(MAX_ANALYSIS_JOB_DESCRIPTION_LENGTH + 1),
        responsibilities: [],
      });

      expect(description).toHaveLength(MAX_ANALYSIS_JOB_DESCRIPTION_LENGTH);
    });

    it("rejects oversized structured content before sending it to the API", () => {
      expect(resumeExceedsAnalysisLimit({ summary: "x".repeat(30001) })).toBe(true);
      expect(resumeExceedsAnalysisLimit({ summary: "A concise resume" })).toBe(false);
    });
  });

  it("awards points only for complete sections present in the resume", () => {
    const resume = emptyResume({ name: "Ari", email: "ari@example.com" });
    resume.summary = "A " + "professional developer ".repeat(5);
    resume.projects.push({
      id: "p1",
      name: "Portfolio",
      description: "Built a portfolio site",
      tech: "",
      repo: "",
      demo: "",
      bullets: [],
    });
    resume.education.push({
      id: "e1",
      degree: "BSc",
      institution: "",
      field: "",
      start: "",
      end: "",
      grade: "",
    });
    resume.skills[0]!.skills.push("TypeScript");

    const report = atsReadiness(resume);

    expect(report.score).toBe(100);
    expect(report.checks.every((check) => check.passed)).toBe(true);
  });
});
