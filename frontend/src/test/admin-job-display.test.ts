import { describe, expect, it } from "vitest";
import { adminJobProviderName, formatAdminJobPostedDate } from "@/lib/admin-job-display";

describe("Admin job table display", () => {
  it("shows only the configured provider from the source label", () => {
    expect(adminJobProviderName("Acme Systems · Greenhouse")).toBe("Greenhouse");
    expect(adminJobProviderName("Studio · Ashby")).toBe("Ashby");
    expect(adminJobProviderName("Example · Lever")).toBe("Lever");
    expect(adminJobProviderName("Greenhouse")).toBe("Greenhouse");
    expect(adminJobProviderName("Acme Systems")).toBe("—");
  });

  it("keeps valid posting dates readable and marks missing or invalid dates unavailable", () => {
    const postedAt = "2026-04-01T00:00:00.000Z";
    expect(formatAdminJobPostedDate(postedAt)).toBe(new Date(postedAt).toLocaleDateString());
    expect(formatAdminJobPostedDate(null)).toBe("Posting date unavailable");
    expect(formatAdminJobPostedDate("not-a-date")).toBe("Posting date unavailable");
  });
});
