import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authMocks = vi.hoisted(() => ({
  hasSession: vi.fn<() => Promise<boolean>>(),
  onChange: vi.fn<(callback: (signedIn: boolean) => void) => () => void>(),
}));

vi.mock("@/services/backend", () => ({ auth: authMocks }));

import { useLandingAuthStatus } from "@/hooks/use-landing-auth-status";

describe("useLandingAuthStatus", () => {
  let changeSession: ((signedIn: boolean) => void) | undefined;

  beforeEach(() => {
    changeSession = undefined;
    authMocks.hasSession.mockReset();
    authMocks.onChange.mockReset();
    authMocks.onChange.mockImplementation((callback) => {
      changeSession = callback;
      return () => {
        changeSession = undefined;
      };
    });
  });

  it("keeps auth actions unresolved while a slow session restore is pending", async () => {
    let resolveSession!: (signedIn: boolean) => void;
    authMocks.hasSession.mockReturnValue(
      new Promise((resolve) => {
        resolveSession = resolve;
      }),
    );

    const { result } = renderHook(() => useLandingAuthStatus());

    expect(result.current).toBe("loading");
    expect(authMocks.hasSession).toHaveBeenCalledOnce();
    await act(async () => resolveSession(false));
    await waitFor(() => expect(result.current).toBe("anonymous"));
  });

  it("restores an authenticated browser session", async () => {
    authMocks.hasSession.mockResolvedValue(true);

    const { result } = renderHook(() => useLandingAuthStatus());

    await waitFor(() => expect(result.current).toBe("authenticated"));
  });

  it("keeps a logout event newer than a pending session restore", async () => {
    let resolveSession!: (signedIn: boolean) => void;
    authMocks.hasSession.mockReturnValue(
      new Promise((resolve) => {
        resolveSession = resolve;
      }),
    );
    const { result } = renderHook(() => useLandingAuthStatus());

    act(() => changeSession?.(false));
    await act(async () => resolveSession(true));

    expect(result.current).toBe("anonymous");
  });

  it("updates when sign-in or logout happens while the landing page is mounted", () => {
    authMocks.hasSession.mockResolvedValue(false);
    const { result } = renderHook(() => useLandingAuthStatus());

    act(() => changeSession?.(true));
    expect(result.current).toBe("authenticated");

    act(() => changeSession?.(false));
    expect(result.current).toBe("anonymous");
  });
});
