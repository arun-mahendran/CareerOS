import { startOfDay } from "@/lib/calendar";
import type { Application } from "@/lib/applications";
import type { CalendarEventRecord } from "@/services/backend";

export type PendingFollowUp = {
  key: string;
  application: Application;
  event?: CalendarEventRecord;
  startsAt: Date;
  purpose: string;
  status: "overdue" | "today" | "upcoming";
};

export function canSyncLegacyFollowUp(
  existingStatus: string | undefined,
  explicitlyReopened: boolean,
): boolean {
  return existingStatus === undefined || existingStatus === "scheduled" || explicitlyReopened;
}

const PURPOSES: Record<string, string> = {
  application_status_inquiry: "Application status inquiry",
  interview_follow_up: "Interview follow-up",
  recruiter_communication: "Recruiter communication",
  offer_follow_up: "Offer follow-up",
  other: "Other",
};

export function listPendingFollowUps(
  apps: Application[],
  events: CalendarEventRecord[],
  now = new Date(),
): PendingFollowUp[] {
  const byId = new Map(apps.map((app) => [app.id, app]));
  const representedLegacy = new Set(
    events
      .filter((event) => event.idempotency_key?.startsWith("legacy-follow-up:"))
      .map((event) => event.application_id),
  );
  const pending: PendingFollowUp[] = events
    .filter(
      (event) =>
        event.activity_kind === "FOLLOW_UP" &&
        event.activity_status === "scheduled" &&
        event.application_id,
    )
    .flatMap((event) => {
      const application = byId.get(event.application_id!);
      if (!application) return [];
      const date = event.all_day
        ? new Date(`${event.starts_at.slice(0, 10)}T00:00:00`)
        : new Date(event.starts_at);
      return [
        {
          key: event.id,
          application,
          event,
          startsAt: date,
          purpose: PURPOSES[event.follow_up_purpose ?? "other"] ?? "Other",
          status: state(date, now),
        },
      ];
    });

  for (const application of apps) {
    if (
      !application.followUpOn ||
      application.followUpDone ||
      representedLegacy.has(application.id)
    )
      continue;
    const startsAt = new Date(`${application.followUpOn}T00:00:00`);
    pending.push({
      key: `legacy:${application.id}`,
      application,
      startsAt,
      purpose: "Application follow-up",
      status: state(startsAt, now),
    });
  }

  return pending.sort(
    (a, b) =>
      Number(a.status !== "overdue") - Number(b.status !== "overdue") ||
      a.startsAt.getTime() - b.startsAt.getTime(),
  );
}

function state(date: Date, now: Date): PendingFollowUp["status"] {
  if (+startOfDay(date) < +startOfDay(now)) return "overdue";
  if (+startOfDay(date) === +startOfDay(now)) return "today";
  return "upcoming";
}
