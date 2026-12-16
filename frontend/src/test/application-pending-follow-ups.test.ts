import { describe, expect, it } from "vitest";
import { canSyncLegacyFollowUp, listPendingFollowUps } from "@/lib/application-follow-ups";
import type { Application } from "@/lib/applications";
import type { CalendarEventRecord } from "@/services/backend";

const app = (id: string, date = "", done = false) =>
  ({
    id,
    company: `Company ${id}`,
    title: `Role ${id}`,
    followUpOn: date,
    followUpDone: done,
  }) as Application;

const event = (
  id: string,
  applicationId: string,
  startsAt: string,
  status: "scheduled" | "completed" | "cancelled" = "scheduled",
  key?: string,
) =>
  ({
    id,
    application_id: applicationId,
    activity_kind: "FOLLOW_UP",
    activity_status: status,
    starts_at: startsAt,
    all_day: false,
    follow_up_purpose: "recruiter_communication",
    idempotency_key: key ?? null,
  }) as CalendarEventRecord;

describe("pending follow-up drawer data", () => {
  const now = new Date("2026-12-16T12:00:00");

  it("shows all scheduled events, with overdue entries first and all others chronological", () => {
    const apps = [app("late"), app("today"), app("next"), app("far"), app("done")];
    const items = listPendingFollowUps(
      apps,
      [
        event("next", "next", "2026-12-17T10:00:00"),
        event("late", "late", "2026-12-14T10:00:00"),
        event("far", "far", "2027-01-16T10:00:00"),
        event("today", "today", "2026-12-16T18:00:00"),
        event("done", "done", "2026-12-15T10:00:00", "completed"),
      ],
      now,
    );
    expect(items.map((item) => item.key)).toEqual(["late", "today", "next", "far"]);
    expect(items.map((item) => item.status)).toEqual(["overdue", "today", "upcoming", "upcoming"]);
    expect(items[0]?.purpose).toBe("Recruiter communication");
  });

  it("does not recreate completed legacy dates and retains unrelated pending follow-ups", () => {
    const legacy = app("legacy", "2026-12-15");
    const other = app("other");
    const items = listPendingFollowUps(
      [legacy, other],
      [
        event(
          "legacy-event",
          "legacy",
          "2026-12-15T09:00:00",
          "completed",
          "legacy-follow-up:legacy",
        ),
        event("other-event", "other", "2026-12-16T17:00:00"),
      ],
      now,
    );
    expect(items.map((item) => item.key)).toEqual(["other-event"]);
  });

  it("keeps completed and cancelled legacy activities closed unless explicitly rescheduled", () => {
    expect(canSyncLegacyFollowUp("completed", false)).toBe(false);
    expect(canSyncLegacyFollowUp("cancelled", false)).toBe(false);
    expect(canSyncLegacyFollowUp("completed", true)).toBe(true);
    expect(canSyncLegacyFollowUp("scheduled", false)).toBe(true);
    expect(canSyncLegacyFollowUp(undefined, false)).toBe(true);
  });
});
