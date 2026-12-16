import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PendingFollowUpsDrawer } from "@/routes/_authenticated/applications";
import type { PendingFollowUp } from "@/lib/application-follow-ups";

vi.mock("@/services/backend", () => ({
  calendarEvents: { activities: vi.fn(), update: vi.fn(), create: vi.fn() },
  db: {},
  auth: {},
  subscription: { status: vi.fn() },
}));
vi.mock("@/components/app-shell", () => ({ PageHeader: () => null }));

afterEach(() => cleanup());

const item = {
  key: "event-1",
  application: { id: "app-1", company: "Example Co", title: "Engineer" },
  startsAt: new Date("2026-12-17T10:00:00"),
  purpose: "Recruiter communication",
  status: "upcoming",
} as PendingFollowUp;

function renderDrawer(items: PendingFollowUp[]) {
  return render(<PendingFollowUpsDrawer open items={items} onOpenChange={vi.fn()}
    onDone={vi.fn(async () => {})} onEdit={vi.fn()} onCancel={vi.fn(async () => {})} />);
}

describe("pending follow-ups drawer", () => {
  it("shows the empty state when all follow-ups are complete", () => {
    renderDrawer([]);
    expect(screen.getByRole("dialog")).toHaveTextContent("Pending follow-ups");
    expect(screen.getByText("You're all caught up.")).toBeVisible();
  });

  it("shows application context, timing and actions in an accessible sheet", () => {
    renderDrawer([item]);
    expect(screen.getByText("Example Co")).toBeVisible();
    expect(screen.getByText("Engineer")).toBeVisible();
    expect(screen.getByText("Recruiter communication")).toBeVisible();
    expect(screen.getByText("Upcoming")).toBeVisible();
    expect(screen.getByRole("button", { name: "Mark done" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Edit" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
    expect(screen.getByRole("dialog").className).toContain("w-full");
  });
});
