import { describe, expect, it } from "vitest";
import { formatRelativeTime } from "@/lib/relative-time";

const NOW = new Date("2026-12-16T12:00:00.000Z");
const ago = (milliseconds: number) => new Date(NOW.getTime() - milliseconds).toISOString();

describe("relative elapsed time", () => {
  it("uses completed minutes, including the 59 and 60 minute boundary", () => {
    expect(formatRelativeTime(ago(59 * 60_000), NOW)).toBe("59 minutes ago");
    expect(formatRelativeTime(ago(60 * 60_000), NOW)).toBe("1 hour ago");
  });

  it("uses completed hours and changes to days at 24 hours", () => {
    expect(formatRelativeTime(ago(23 * 3_600_000), NOW)).toBe("23 hours ago");
    expect(formatRelativeTime(ago(24 * 3_600_000), NOW)).toBe("1 day ago");
    expect(formatRelativeTime(ago(37 * 3_600_000), NOW)).toBe("1 day ago");
    expect(formatRelativeTime(ago(48 * 3_600_000), NOW)).toBe("2 days ago");
  });

  it("formats singular units and documented fixed month and year blocks", () => {
    expect(formatRelativeTime(ago(1), NOW)).toBe("Just now");
    expect(formatRelativeTime(ago(60_000), NOW)).toBe("1 minute ago");
    expect(formatRelativeTime(ago(29 * 86_400_000), NOW)).toBe("29 days ago");
    expect(formatRelativeTime(ago(30 * 86_400_000), NOW)).toBe("1 month ago");
    expect(formatRelativeTime(ago(60 * 86_400_000), NOW)).toBe("2 months ago");
    expect(formatRelativeTime(ago(365 * 86_400_000), NOW)).toBe("1 year ago");
    expect(formatRelativeTime(ago(730 * 86_400_000), NOW)).toBe("2 years ago");
  });

  it("handles absent, invalid and future timestamps", () => {
    expect(formatRelativeTime(null, NOW)).toBeNull();
    expect(formatRelativeTime(undefined, NOW)).toBeNull();
    expect(formatRelativeTime("not-a-timestamp", NOW)).toBeNull();
    expect(formatRelativeTime(new Date(NOW.getTime() + 60_000).toISOString(), NOW)).toBe("Just now");
    expect(formatRelativeTime(ago(60_000), new Date("invalid"))).toBeNull();
  });
});
