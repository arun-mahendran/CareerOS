import { queryOptions } from "@tanstack/react-query";
import type { Job } from "@/lib/data";
import { USE_API, jobs, type LiveJob } from "@/services/backend";

export type JobCatalog = { jobs: Job[] };

/** Convert an employer-published listing without inventing match scores or missing details. */
export function toCatalogJob(j: LiveJob): Job {
  const mode = j.work_mode === "Remote" || j.work_mode === "Hybrid" || j.work_mode === "On-site" ? j.work_mode : "Not specified";
  const intern = j.employment_type?.toLowerCase() === "internship" || j.level.toLowerCase().includes("intern");
  const associate = j.level.toLowerCase().includes("associate");
  return {
    id: j.id,
    title: j.title,
    company: j.company,
    location: j.location || "Not specified",
    mode,
    level: intern ? "Intern" : associate ? "Associate" : j.level.toLowerCase().includes("entry") ? "Entry" : "Not specified",
    employmentType: j.employment_type,
    salary: j.salary ?? "Not specified",
    posted: j.posted_at_known ? new Date(j.posted_at).toLocaleDateString() : "Posting date unavailable",
    match: null,
    skills: j.skills.map((s) => s.name),
    skillRequirements: j.skills.map((s) => ({
      skill: s.name,
      ...(s.category !== undefined ? { category: s.category } : {}),
      // Job skill levels are stored as percentages by the API and mapped to
      // the page's four-level scale. Keep source importance intact.
      level: s.required_level > 0 ? Math.max(1, Math.min(4, Math.ceil(s.required_level / 25))) : null,
      importance: s.importance.toUpperCase() === "PREFERRED" ? "Preferred" : s.importance.toUpperCase() === "REQUIRED" ? "Required" : "Unspecified",
    })),
    requirementsVersion: j.content_version ?? j.updated_at,
    missing: [],
    about: j.description,
    responsibilities: j.requirements,
    portal: j.apply_url,
    companyId: j.company_id,
  };
}

export const jobCatalogQuery = queryOptions({
  queryKey: ["job-catalog"],
  queryFn: async (): Promise<JobCatalog> => {
    if (!USE_API) return { jobs: [] };
    const page = await jobs.catalog({ page: 1, page_size: 25, sort: "newest" });
    return { jobs: page.items.map(toCatalogJob) };
  },
  staleTime: 180_000,
});

export const recentJobsQuery = queryOptions({
  queryKey: ["opportunities", "recent"],
  queryFn: () => jobs.list({ page: 1, page_size: 3, sort: "newest" }),
  staleTime: 60_000,
});
