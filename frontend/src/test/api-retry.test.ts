import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError, MAINTENANCE_EVENT, request, retryTransientApiRequest } from "@/services/api";
import { unreadNotificationsQuery } from "@/lib/notifications";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("API query retry policy", () => {
  it("does not retry unread-count failures and deduplicates remounts for two minutes", () => {
    expect(unreadNotificationsQuery.retry).toBe(false);
    expect(unreadNotificationsQuery.staleTime).toBe(120_000);
    expect(unreadNotificationsQuery.refetchInterval).toBeUndefined();
  });

  it("retries one time for network and server failures", () => {
    expect(retryTransientApiRequest(0, new ApiError(0, "offline"))).toBe(true);
    expect(retryTransientApiRequest(0, new ApiError(503, "unavailable"))).toBe(true);
    expect(retryTransientApiRequest(1, new ApiError(503, "unavailable"))).toBe(false);
    expect(retryTransientApiRequest(0, new ApiError(503, "maintenance", undefined, "MAINTENANCE_MODE"))).toBe(false);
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

    await expect(request("/ai/assistant/status", { auth: false })).rejects.toMatchObject({
      status: 503,
      message: "CareerOS AI is not configured. Set GEMINI_API_KEY on the API server.",
    });
  });

  it("sends multipart uploads without overriding the browser boundary header", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ data: {}, warnings: [], unmapped_content: "" }));
    vi.stubGlobal("fetch", fetchMock);
    const body = new FormData();
    body.append("upload", new File(["resume"], "resume.pdf", { type: "application/pdf" }));

    await request("/data/resumes/import/parse", { method: "POST", body, auth: false });

    const options = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(options.body).toBe(body);
    expect(options.headers).not.toHaveProperty("Content-Type");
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

    await expect(request("/ai/assistant", { method: "POST", body: { messages: [] }, auth: false })).rejects.toMatchObject({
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

    await expect(request("/ai/assistant", { method: "POST", body: { messages: [] }, auth: false })).rejects.toMatchObject({
      status: 429,
      message: "AI assistant is temporarily at capacity; try again shortly.",
    });
  });

  it("only reports a 503 with the maintenance-specific code as maintenance", async () => {
    const received: Event[] = [];
    const handler = (event: Event) => received.push(event);
    window.addEventListener(MAINTENANCE_EVENT, handler);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { status: 503, code: "SERVICE_UNAVAILABLE" } }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { status: 500, code: "MAINTENANCE_MODE", details: { enabled: true } } }), { status: 500 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { status: 503, code: "MAINTENANCE_MODE", details: { enabled: true } } }), { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(request("/unrelated", { auth: false })).rejects.toMatchObject({ status: 503, code: "SERVICE_UNAVAILABLE" });
    await expect(request("/wrong-status", { auth: false })).rejects.toMatchObject({ status: 500, code: "MAINTENANCE_MODE" });
    expect(received).toHaveLength(0);
    await expect(request("/maintenance", { auth: false })).rejects.toMatchObject({ status: 503, code: "MAINTENANCE_MODE" });
    expect(received).toHaveLength(1);
    expect((received[0] as CustomEvent).detail).toMatchObject({ enabled: true });
    window.removeEventListener(MAINTENANCE_EVENT, handler);
  });

  it("marks only confirmed pre-handler save rejections for the maintenance warning", async () => {
    const received: CustomEvent[] = [];
    const handler = (event: Event) => received.push(event as CustomEvent);
    window.addEventListener(MAINTENANCE_EVENT, handler);
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
      error: {
        status: 503,
        code: "MAINTENANCE_MODE",
        details: { enabled: true, rejected_before_handler: true },
      },
      }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: {
          status: 503,
          code: "MAINTENANCE_MODE",
          details: { enabled: true, rejected_before_handler: true },
        },
      }), { status: 503 })));

    await expect(request("/save", { method: "POST", maintenanceAction: "save", auth: false })).rejects.toMatchObject({ code: "MAINTENANCE_MODE" });
    await expect(request("/auth/login", { method: "POST", auth: false })).rejects.toMatchObject({ code: "MAINTENANCE_MODE" });
    expect(received).toHaveLength(2);
    expect(received[0]?.detail.saveRejected).toBe(true);
    expect(received[1]?.detail.saveRejected).toBe(false);
    window.removeEventListener(MAINTENANCE_EVENT, handler);
  });
});
