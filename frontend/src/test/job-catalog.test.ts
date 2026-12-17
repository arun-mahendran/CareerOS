import { describe, expect, it } from "vitest";
import { toCatalogJob } from "@/lib/job-catalog";
import { analyze, hasLimitedJobCoverage, readiness, statusOf, targetLevelFromPercentage } from "@/lib/skills/model";
import type { LiveJob } from "@/services/backend";

const liveJob: LiveJob = {
  id: "job-1", slug: "acme-engineer", title: "Engineer", company_id: "co-1", company: "Acme", location: "Remote",
  work_mode: "Remote", level: "Mid", salary: null, description: "Published description", requirements: ["Build APIs"],
  skills: [{ name: "SQL", required_level: 60, importance: "REQUIRED" }], posted_at: "2026-11-01T00:00:00Z", posted_at_known: true,
  updated_at: null, first_seen_at: "2026-11-02T00:00:00Z", employment_type: null, department: null, is_new: false,
  source: { key: "greenhouse-acme", name: "Acme · Greenhouse", kind: "ATS", is_demo: false },
  official_url: "https://example.com/job", apply_url: "https://example.com/apply", status: "ACTIVE", saved: false,
};

describe("live job catalog", () => {
  it("does not fabricate a match score, salary, level, or skill gaps", () => {
    const job = toCatalogJob(liveJob);
    expect(job.match).toBeNull();
    expect(job.salary).toBe("Not specified");
    expect(job.level).toBe("Not specified");
    expect(job.missing).toEqual([]);
  });

  it("keeps employer-published skills, requirements and official application link", () => {
    const job = toCatalogJob(liveJob);
    expect(job.skills).toEqual(["SQL"]);
    expect(job.responsibilities).toEqual(["Build APIs"]);
    expect(job.portal).toBe("https://example.com/apply");
  });

  it("preserves the published employment type when available", () => {
    const job = toCatalogJob({ ...liveJob, employment_type: "Full-time" });
    expect(job.employmentType).toBe("Full-time");
  });

  it("does not present a fallback discovery timestamp as a publication date", () => {
    const job = toCatalogJob({ ...liveJob, posted_at_known: false });
    expect(job.posted).toBe("Posting date unavailable");
  });

  it("keeps structured required and preferred levels from the selected job", () => {
    const job = toCatalogJob({ ...liveJob, skills: [
      { name: "React.js", required_level: 80, importance: "REQUIRED" },
      { name: "AWS", required_level: 50, importance: "PREFERRED" },
    ] });
    expect(job.skillRequirements).toEqual([
      { skill: "React.js", level: 4, importance: "Required" },
      { skill: "AWS", level: 2, importance: "Preferred" },
    ]);
    const result = analyze(job.skillRequirements!, [{ skill: "React", level: 3, source: "assessment", updated_at: "2026-12-01" }], null, "job");
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({ skill: "React.js", current: 3, level: 4, status: "improve" });
  });

  it("keeps focus recommendations scoped to the selected job requirements", () => {
    const rated = [
      { skill: "Python", level: 0, source: "self" as const, updated_at: "2026-12-01" },
      { skill: "React", level: 0, source: "self" as const, updated_at: "2026-12-01" },
    ];
    const pythonJob = analyze([{ skill: "Python", level: 3, importance: "Required" }], rated, null, "job");
    const frontendJob = analyze([{ skill: "React", level: 3, importance: "Required" }], rated, null, "job");

    expect(pythonJob.filter((item) => item.priority > 0).map((item) => item.skill)).toEqual(["Python"]);
    expect(frontendJob.filter((item) => item.priority > 0).map((item) => item.skill)).toEqual(["React"]);
  });

  it("labels presence without claiming proficiency alignment", () => {
    const requirement = [{ skill: "Communication", level: null, importance: "Unspecified" as const }];
    const items = analyze(requirement, [{ skill: "Communication", level: 3, source: "assessment", updated_at: "2026-12-01" }], null, "job");

    expect(items[0]).toMatchObject({ status: "skill_present", level: null });
    expect(statusOf(undefined, null)).toBe("not_assessed");
    expect(statusOf(0, null)).toBe("missing");
    expect(readiness(items)).toBeNull();
    expect(hasLimitedJobCoverage(requirement)).toBe(true);
    expect(hasLimitedJobCoverage([{ ...requirement[0]!, importance: "Required" }])).toBe(false);
    expect(targetLevelFromPercentage(0)).toBeNull();
    expect(targetLevelFromPercentage(null)).toBeNull();
    expect(targetLevelFromPercentage(60)).toBe(3);
  });
});
