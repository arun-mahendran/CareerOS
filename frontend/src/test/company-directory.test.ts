import { describe, expect, it } from "vitest";
import type { Company, Job } from "@/lib/data";
import { EMPTY_FILTERS, filterCompanies, filterOptions, jobsFor, paginateItems, paginationPages } from "@/lib/companies/directory";

const co = (o: Partial<Company> & Pick<Company, "id" | "name">): Company => ({
  slug: o.id, industry: "Not specified", hq: "Not specified", website: "", careers: "", logo: "", about: "", activeJobs: 0, followed: false, ...o,
});
const job = (o: Partial<Job> & Pick<Job, "id" | "title" | "company">): Job => ({
  location: "Not specified", mode: "Not specified", level: "Not specified", salary: "Not specified", posted: "", match: null,
  skills: [], missing: [], about: "", responsibilities: [], portal: "", ...o,
});

const companies = [
  co({ id: "a", name: "Airbnb", industry: "Travel", hq: "San Francisco", activeJobs: 3, followed: true }),
  co({ id: "r", name: "Ramp", industry: "Fintech", hq: "New York", activeJobs: 0 }),
  co({ id: "s", name: "Stripe", industry: "Fintech" }),
];
const jobs = [
  job({ id: "1", title: "Data Engineer", company: "Airbnb", companyId: "a", location: "Remote" }),
  job({ id: "2", title: "Product Designer", company: "Ramp", companyId: "r", location: "Bengaluru" }),
];
const names = (f: Partial<typeof EMPTY_FILTERS>) => filterCompanies(companies, jobs, { ...EMPTY_FILTERS, ...f }).map((c) => c.name);

describe("company directory filters", () => {
  it("searches by job title and job location, not only company name", () => {
    expect(names({ q: "designer" })).toEqual(["Ramp"]);
    expect(names({ q: "bengaluru" })).toEqual(["Ramp"]);
    expect(names({ q: "fintech" })).toEqual(["Ramp", "Stripe"]);
  });
  it("does not match the 'Not specified' placeholder", () => {
    expect(names({ q: "specified" })).toEqual([]);
  });
  it("filters by industry, headquarters, active jobs and followed", () => {
    expect(names({ industry: "Fintech" })).toEqual(["Ramp", "Stripe"]);
    expect(names({ location: "New York" })).toEqual(["Ramp"]);
    expect(names({ activeOnly: true })).toEqual(["Airbnb"]);
    expect(names({ followedOnly: true })).toEqual(["Airbnb"]);
  });
  it("offers only known industries and locations", () => {
    expect(filterOptions(companies)).toEqual({ industries: ["Fintech", "Travel"], locations: ["New York", "San Francisco"] });
  });
  it("matches company jobs by server id before name", () => {
    expect(jobsFor(companies[0]!, [...jobs, job({ id: "3", title: "X", company: "Airbnb", companyId: "other" })]).map((j) => j.id)).toEqual(["1"]);
  });
});

describe("company directory pagination", () => {
  it.each([0, 1, 12, 13, 24, 25, 50])("paginates a catalog of %i companies without gaps or duplicates", (count) => {
    const catalog = Array.from({ length: count }, (_, i) => `company-${i + 1}`);
    const pageCount = Math.ceil(catalog.length / 12);
    const pages = Array.from({ length: pageCount }, (_, i) => paginateItems(catalog, i + 1));
    const flattened = pages.flat();

    expect(pages.every((page) => page.length <= 12)).toBe(true);
    expect(flattened).toEqual(catalog);
    expect(new Set(flattened).size).toBe(count);
    expect(paginateItems(catalog, pageCount || 1)).toHaveLength(count === 0 ? 0 : count % 12 || 12);
  });

  it("filters the complete catalog before slicing pages", () => {
    const catalog = Array.from({ length: 50 }, (_, i) => co({
      id: `company-${String(i + 1).padStart(2, "0")}`,
      name: `Company ${String(i + 1).padStart(2, "0")}`,
      industry: i % 2 === 0 ? "Technology" : "Finance",
      activeJobs: i % 2 === 0 ? 2 : 0,
      followed: i % 2 === 0,
    }));
    const filtered = filterCompanies(catalog, [], { ...EMPTY_FILTERS, industry: "Technology", activeOnly: true, followedOnly: true });

    expect(filtered).toHaveLength(25);
    expect(paginateItems(filtered, 1)).toHaveLength(12);
    expect(paginateItems(filtered, 2)).toHaveLength(12);
    expect(paginateItems(filtered, 3)).toHaveLength(1);
    expect(paginateItems(filtered, 1).at(-1)?.name).toBe("Company 23");
    expect(paginateItems(filtered, 2)[0]?.name).toBe("Company 25");
  });

  it("uses compact page numbers with ellipses for large catalogs", () => {
    expect(paginationPages(1, 10)).toEqual([1, 2, 3, 4, 5, null, 10]);
    expect(paginationPages(6, 10)).toEqual([1, null, 5, 6, 7, null, 10]);
    expect(paginationPages(10, 10)).toEqual([1, null, 6, 7, 8, 9, 10]);
    expect(paginationPages(1, 0)).toEqual([]);
  });
});
