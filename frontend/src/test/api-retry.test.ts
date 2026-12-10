import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError, request, retryTransientApiRequest } from "@/services/api";

afterEach(() => {
  vi.unstubAllGlobals();
});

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

  it("preserves safe provider configuration details from server errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              status: 503,
              message: "CareerOS AI is not configured. Set GEMINI_API_KEY on the API server.",
            },
          }),
          { status: 503, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    await expect(request("/ai/assistant/status")).rejects.toMatchObject({
      status: 503,
      message: "CareerOS AI is not configured. Set GEMINI_API_KEY on the API server.",
    });
  });

  it("preserves the assistant timeout message from a 504 response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              status: 504,
              message: "AI service timed out; please retry.",
            },
          }),
          { status: 504, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    await expect(request("/ai/assistant", { method: "POST", body: { messages: [] } })).rejects.toMatchObject({
      status: 504,
      message: "AI service timed out; please retry.",
    });
  });

  it("preserves the assistant capacity message from a 429 response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              status: 429,
              message: "AI assistant is temporarily at capacity; try again shortly.",
            },
          }),
          { status: 429, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    await expect(request("/ai/assistant", { method: "POST", body: { messages: [] } })).rejects.toMatchObject({
      status: 429,
      message: "AI assistant is temporarily at capacity; try again shortly.",
    });
  });
});
