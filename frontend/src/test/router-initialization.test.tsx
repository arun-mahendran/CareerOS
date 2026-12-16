import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockCreateRouter } = vi.hoisted(() => ({
  mockCreateRouter: vi.fn(),
}));

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  createRouter: mockCreateRouter,
}));

import { getRouter } from "@/router";

describe("router initialization", () => {
  beforeEach(() => {
    const serverRouter = {
      isServer: true,
      history: undefined,
      latestLocation: undefined,
      get state() {
        throw new Error("Router state is not initialized during SSR");
      },
    };
    mockCreateRouter.mockReset().mockReturnValue(serverRouter);
  });

  it("does not read router state before client stores initialize", () => {
    expect(() => getRouter()).not.toThrow();
    expect(mockCreateRouter.mock.calls[0]?.[0]).toMatchObject({
      scrollRestoration: true,
      getScrollRestorationKey: expect.any(Function),
      scrollToTopSelectors: [expect.any(Function)],
    });
  });
});
