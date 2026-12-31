import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { jobCatalogQuery } from "@/lib/job-catalog";

const { catalogJobs } = vi.hoisted(() => ({ catalogJobs: vi.fn() }));
vi.mock("@/services/backend", () => ({ USE_API: true, jobs: { catalog: catalogJobs } }));

describe("job catalog requests", () => {
  afterEach(() => vi.clearAllMocks());

  it("uses one bounded job request without loading the unused company directory", async () => {
    catalogJobs.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 25, meta: null });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const result = await client.fetchQuery(jobCatalogQuery);

    expect(result.jobs).toEqual([]);
    expect(catalogJobs).toHaveBeenCalledTimes(1);
    expect(catalogJobs).toHaveBeenCalledWith({ page: 1, page_size: 25, sort: "newest" });
    client.clear();
  });
});
