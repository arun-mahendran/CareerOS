import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JobSearchPicker } from "@/components/job-search-picker";

const { listJobs, getJob } = vi.hoisted(() => ({ listJobs: vi.fn(), getJob: vi.fn() }));
vi.mock("@/services/backend", () => ({ USE_API: true, jobs: { list: listJobs, get: getJob } }));

const summary = {
  id: "older-job", slug: "older-job", title: "Senior Engineer", company_id: "co-1", company: "Acme",
  company_logo_url: null, location: "Remote", work_mode: "Remote", level: "Senior", salary: null,
  posted_at: "2026-01-01T00:00:00Z", posted_at_known: true, saved: false,
};
const detail = {
  ...summary, description: "Build systems", requirements: ["Build APIs"], skills: [], apply_url: "https://example.test/jobs/older-job",
};

describe("JobSearchPicker", () => {
  let client: QueryClient;

  beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    listJobs.mockResolvedValue({ items: [summary], total: 51, page: 1, page_size: 25, meta: null });
    getJob.mockResolvedValue(detail);
  });

  afterEach(() => {
    client.clear();
    vi.clearAllMocks();
  });

  it("searches and pages on the server, then fetches full detail for the selected older job", async () => {
    const onSelect = vi.fn();
    render(<QueryClientProvider client={client}><JobSearchPicker value={null} onSelect={onSelect} /></QueryClientProvider>);

    fireEvent.focus(screen.getByRole("searchbox", { name: "Search job listings" }));
    await screen.findByRole("option", { name: /Senior Engineer/ });
    expect(listJobs).toHaveBeenCalledWith(expect.objectContaining({ page: 1, page_size: 25 }));

    fireEvent.change(screen.getByRole("searchbox", { name: "Search job listings" }), { target: { value: "older senior" } });
    await waitFor(() => expect(listJobs).toHaveBeenLastCalledWith(expect.objectContaining({ q: "older senior", page: 1, page_size: 25 })));
    fireEvent.click(await screen.findByRole("button", { name: /Next/ }));
    await waitFor(() => expect(listJobs).toHaveBeenLastCalledWith(expect.objectContaining({ q: "older senior", page: 2, page_size: 25 })));

    fireEvent.click(await screen.findByRole("option", { name: /Senior Engineer/ }));
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(detail));
    expect(getJob).toHaveBeenCalledWith("older-job");
  });
});
