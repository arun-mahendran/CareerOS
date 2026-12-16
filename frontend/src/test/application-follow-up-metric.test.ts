import { describe, expect, it } from "vitest";
import { countPendingFollowUps, hasPendingFollowUp } from "@/lib/applications";

describe("pending application follow-ups", () => {
  it("counts overdue and future incomplete follow-ups as pending", () => {
    expect(hasPendingFollowUp({ followUpOn: "2020-01-01", followUpDone: false })).toBe(true);
    expect(hasPendingFollowUp({ followUpOn: "2099-01-01", followUpDone: false })).toBe(true);
  });

  it("excludes completed and unscheduled follow-ups", () => {
    expect(hasPendingFollowUp({ followUpOn: "2099-01-01", followUpDone: true })).toBe(false);
    expect(hasPendingFollowUp({ followUpOn: "", followUpDone: false })).toBe(false);
  });

  it("counts scheduled Calendar follow-ups and excludes completed or cancelled ones", () => {
    const apps = [
      { id: "scheduled", followUpOn: "", followUpDone: false },
      { id: "completed", followUpOn: "", followUpDone: false },
      { id: "cancelled", followUpOn: "", followUpDone: false },
    ];
    const events = [
      { application_id: "scheduled", activity_kind: "FOLLOW_UP", activity_status: "scheduled" },
      { application_id: "completed", activity_kind: "FOLLOW_UP", activity_status: "completed" },
      { application_id: "cancelled", activity_kind: "FOLLOW_UP", activity_status: "cancelled" },
      { application_id: null, activity_kind: "FOLLOW_UP", activity_status: "scheduled" },
    ];
    expect(countPendingFollowUps(apps, events)).toBe(1);
  });

  it("does not double-count a legacy date copied into Calendar", () => {
    const apps = [{ id: "legacy", followUpOn: "2020-01-01", followUpDone: false }];
    const events = [{
      application_id: "legacy", activity_kind: "FOLLOW_UP", activity_status: "scheduled",
      idempotency_key: "legacy-follow-up:legacy",
    }];
    expect(countPendingFollowUps(apps, events)).toBe(1);
    expect(countPendingFollowUps(apps, [{ ...events[0]!, activity_status: "cancelled" }])).toBe(0);
    expect(countPendingFollowUps(apps, [{ ...events[0]!, activity_status: "completed" }])).toBe(0);
  });

  it("preserves other pending follow-ups when one event is completed", () => {
    const apps = [{ id: "app", followUpOn: "2026-12-20", followUpDone: false }];
    const events = [
      { application_id: "app", activity_kind: "FOLLOW_UP", activity_status: "completed", idempotency_key: "application-follow_up:one" },
      { application_id: "app", activity_kind: "FOLLOW_UP", activity_status: "scheduled", idempotency_key: "application-follow_up:two" },
    ];
    expect(countPendingFollowUps(apps, events)).toBe(2);
  });
});
