import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/integrations/lovable/index", () => ({ lovable: {} }));

afterEach(() => {
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("request-triggered notification refresh", () => {
  it("replaces existing requests with POST and sends the browser time zone", async () => {
    vi.stubEnv("VITE_API_URL", "http://localhost:8000/api/v1");
    sessionStorage.setItem("careeros.access", "test-session-token");
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("[]", { status: 200 }))
      .mockResolvedValueOnce(new Response('{"count":1}', { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const { notifications } = await import("@/services/backend");
    expect(await notifications.list()).toEqual([]);
    expect(await notifications.unreadCount()).toEqual({ count: 1 });
    expect(fetch).toHaveBeenCalledTimes(2);
    for (const [i, path] of ["refresh", "refresh-unread-count"].entries()) {
      expect(fetch.mock.calls[i]![0]).toBe(`http://localhost:8000/api/v1/notifications/${path}`);
      expect(fetch.mock.calls[i]![1]).toMatchObject({
        method: "POST",
        body: JSON.stringify({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
      });
    }
  });

  it("retains the existing cadence and focus behavior", async () => {
    vi.stubEnv("VITE_API_URL", "http://localhost:8000/api/v1");
    const { notificationsQuery, unreadNotificationsQuery } = await import("@/lib/notifications");
    expect(unreadNotificationsQuery).toMatchObject({
      enabled: true,
      staleTime: 30_000,
      refetchInterval: 60_000,
      retry: false,
      refetchOnWindowFocus: true,
    });
    expect(notificationsQuery.refetchInterval).toBeUndefined();
    expect(notificationsQuery.refetchOnWindowFocus).toBe(true);
  });

  it("keeps hosted notifications disabled", async () => {
    vi.stubEnv("VITE_API_URL", "");
    const { notificationsQuery, unreadNotificationsQuery } = await import("@/lib/notifications");
    expect(notificationsQuery.enabled).toBe(false);
    expect(unreadNotificationsQuery.enabled).toBe(false);
  });
});
