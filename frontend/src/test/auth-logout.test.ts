import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => vi.stubEnv("VITE_API_URL", "https://api.example.test"));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/integrations/lovable/index", () => ({ lovable: {} }));

import { auth } from "@/services/backend";
import { tokens } from "@/services/api";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => { resolve = resolvePromise; });
  return { promise, resolve };
}

beforeEach(() => tokens.clear());
afterEach(() => {
  tokens.clear();
  vi.unstubAllGlobals();
});

describe("local-first API logout", () => {
  it("captures the current credential, clears local state, and allows a subsequent login during revocation", async () => {
    const revocation = deferred<Response>();
    const fetchMock = vi.fn()
      .mockReturnValueOnce(revocation.promise)
      .mockResolvedValueOnce(Response.json({ access_token: "next-access", refresh_token: "next-refresh" }));
    vi.stubGlobal("fetch", fetchMock);
    tokens.set("current-access", "current-refresh");

    const logout = auth.signOut();

    expect(tokens.access).toBeNull();
    expect(tokens.refresh).toBeNull();
    const logoutOptions = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(logoutOptions.method).toBe("POST");
    expect(logoutOptions.headers).toMatchObject({ Authorization: "Bearer current-access" });

    await auth.signIn("candidate@example.test", "valid-password");
    expect(tokens.access).toBe("next-access");
    expect(tokens.refresh).toBe("next-refresh");

    revocation.resolve(new Response(null, { status: 401 }));
    await expect(logout).rejects.toThrow("Server sign-out could not be confirmed.");
    expect(tokens.access).toBe("next-access");
  });

  it("keeps local credentials cleared when server revocation fails", async () => {
    tokens.set("current-access", "current-refresh");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));

    await expect(auth.signOut()).rejects.toThrow("Can't reach CareerOS right now");
    expect(tokens.access).toBeNull();
    expect(tokens.refresh).toBeNull();
  });

  it("clears this tab without sending a duplicate server revocation", async () => {
    tokens.set("current-access", "current-refresh");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await auth.signOut(false);

    expect(tokens.access).toBeNull();
    expect(tokens.refresh).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
