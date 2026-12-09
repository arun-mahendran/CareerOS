import { describe, expect, it } from "vitest";

import { ApiError, retryTransientApiRequest } from "@/services/api";

describe("API query retry policy", () => {
  it("retries one time for network and server failures", () => {
    expect(retryTransientApiRequest(0, new ApiError(0, "offline"))).toBe(true);
    expect(retryTransientApiRequest(0, new ApiError(503, "unavailable"))).toBe(true);
    expect(retryTransientApiRequest(1, new ApiError(503, "unavailable"))).toBe(false);
  });

  it("does not retry authorization, missing-record, or unknown errors", () => {
    expect(retryTransientApiRequest(0, new ApiError(401, "sign in"))).toBe(false);
    expect(retryTransientApiRequest(0, new ApiError(404, "missing"))).toBe(false);
    expect(retryTransientApiRequest(0, new Error("unexpected"))).toBe(false);
  });
});
