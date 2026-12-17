import { describe, expect, it } from "vitest";
import { adminPageEntries, adminResultRange } from "@/lib/admin-pagination";

describe("Admin Jobs pagination display", () => {
  it("shows the correct range for empty, first, and final partial pages", () => {
    expect(adminResultRange(0, 25, 0)).toEqual({ first: 0, last: 0 });
    expect(adminResultRange(50, 25, 0)).toEqual({ first: 1, last: 25 });
    expect(adminResultRange(51, 25, 2)).toEqual({ first: 51, last: 51 });
    expect(adminResultRange(15, 10, 1)).toEqual({ first: 11, last: 15 });
  });

  it("shows every page for small result sets and ellipses for large sets", () => {
    expect(adminPageEntries(75, 25, 0)).toEqual([0, 1, 2]);
    expect(adminPageEntries(2500, 25, 49)).toEqual([0, { ellipsisAfter: 0 }, 48, 49, 50, { ellipsisAfter: 50 }, 99]);
  });
});
