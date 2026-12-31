import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveOpportunities } from "@/components/live-opportunities";

const { listJobs } = vi.hoisted(() => ({ listJobs: vi.fn() }));

vi.mock("@/services/backend", () => ({ jobs: { list: listJobs } }));
vi.mock("@/lib/use-save-job", () => ({
  useSavedJobs: () => ({
    save: { mutate: vi.fn() },
    remove: { mutate: vi.fn() },
    statusOf: () => undefined,
  }),
}));
vi.mock("@/components/app-shell", () => ({
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));
vi.mock("@/components/brand", () => ({ CompanyMark: () => <span aria-hidden="true" /> }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a {...props}>{children}</a>
  ),
}));

function page(pageNumber: number) {
  return {
    items: [],
    total: 45,
    page: pageNumber,
    page_size: 25,
    meta: {
      last_successful_sync: null,
      configured_sources: 1,
      healthy_sources: 1,
      new_jobs: 0,
      new_window_hours: 72,
      includes_demo: false,
    },
  };
}

describe("opportunities Date posted filter", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    listJobs.mockImplementation(async (filters: { page: number }) => page(filters.page));
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  });

  afterEach(() => {
    queryClient.clear();
    vi.clearAllMocks();
  });

  it("offers every range and resets pagination when a range changes", async () => {
    render(
      <QueryClientProvider client={queryClient}>
        <LiveOpportunities />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(listJobs).toHaveBeenCalledWith(expect.objectContaining({ page: 1, page_size: 25 })));

    const dateFilter = await screen.findByRole("combobox", { name: "Date posted" });
    expect(
      Array.from((dateFilter as HTMLSelectElement).options).map((option) => option.text),
    ).toEqual(["Any time", "Past 24 hours", "Past 3 days", "Past 7 days", "Past 30 days"]);

    await screen.findByRole("button", { name: "Next page" });
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() =>
      expect(listJobs).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })),
    );

    fireEvent.change(dateFilter, { target: { value: "24h" } });
    expect(
      await screen.findByText("Jobs without a verified posting date are excluded."),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(listJobs).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1, posted_within: "24h" }),
      ),
    );
  });
});
