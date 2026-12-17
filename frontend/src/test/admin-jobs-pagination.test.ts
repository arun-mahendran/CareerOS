import { describe, expect, it } from "vitest";
import { adminJobPageEntries, adminJobResultRange } from "@/lib/admin-jobs-pagination";

describe("Admin Jobs pagination display", () => {
  it("shows the correct range for empty, first, and final partial pages", () => {
    expect(adminJobResultRange(0, 25, 0)).toEqual({ first: 0, last: 0 });
    expect(adminJobResultRange(50, 25, 0)).toEqual({ first: 1, last: 25 });
    expect(adminJobResultRange(51, 25, 2)).toEqual({ first: 51, last: 51 });
  });

  it("shows every page for small result sets and ellipses for large sets", () => {
    expect(adminJobPageEntries(75, 25, 0)).toEqual([0, 1, 2]);
    expect(adminJobPageEntries(2500, 25, 49)).toEqual([0, { ellipsisAfter: 0 }, 48, 49, 50, { ellipsisAfter: 50 }, 99]);
  });
});
