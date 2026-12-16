import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LinkedCalendarEvent, Route } from "@/routes/_authenticated/calendar";
import { ApiError } from "@/services/api";
import { calendarEvents } from "@/services/backend";

vi.mock("@/services/backend", () => ({ calendarEvents: { get: vi.fn() } }));
vi.mock("@/lib/applications", () => ({
  applicationsQuery: { queryKey: ["applications"], queryFn: async () => [] },
}));
vi.mock("@/components/app-shell", () => ({ PageHeader: () => null }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function show() {
  const onClose = vi.fn();
  const onEdit = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <LinkedCalendarEvent id="event-id" onClose={onClose} onEdit={onEdit} />
    </QueryClientProvider>,
  );
  return { onClose, onEdit };
}

describe("Calendar notification links", () => {
  it("opens the current record and keeps editing available", async () => {
    const event = {
      id: "event-id",
      type: "INTERVIEW",
      title: "Rescheduled technical interview",
      starts_at: "2026-12-20T12:00:00Z",
      all_day: false,
    };
    vi.mocked(calendarEvents.get).mockResolvedValue(
      event as Awaited<ReturnType<typeof calendarEvents.get>>,
    );
    const { onEdit } = show();
    expect(await screen.findByText(event.title)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(onEdit).toHaveBeenCalledWith(event);
    expect(calendarEvents.get).toHaveBeenCalledWith("event-id");
  });

  it("handles missing or no-longer-owned records without a broken page", async () => {
    vi.mocked(calendarEvents.get).mockRejectedValue(new ApiError(404, "Not found"));
    show();
    expect(await screen.findByText(/deleted or is no longer available/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("offers retry for transient failures", async () => {
    vi.mocked(calendarEvents.get).mockRejectedValue(new ApiError(503, "Unavailable"));
    show();
    expect(await screen.findByRole("button", { name: "Retry" })).toBeVisible();
  });

  it("ignores invalid event identifiers", () => {
    const validate = Route.options.validateSearch as (search: Record<string, unknown>) => {
      event?: string;
    };
    expect(validate({ event: "../another-route" })).toEqual({});
    expect(validate({ event: "34cf6445-13fa-4e21-a958-d6d26b5d31b6" })).toEqual({
      event: "34cf6445-13fa-4e21-a958-d6d26b5d31b6",
    });
  });
});
