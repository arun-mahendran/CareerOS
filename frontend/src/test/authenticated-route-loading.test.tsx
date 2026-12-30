import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { Fragment } from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { routeTree } from "@/routeTree.gen";
import { auth, type AppUser } from "@/services/backend";

const routeOptions = routeTree.options as typeof routeTree.options & { shellComponent?: unknown };
const hadShellComponent = Object.prototype.hasOwnProperty.call(routeTree.options, "shellComponent");
const originalShellComponent = routeOptions.shellComponent;
let hydratedRoot: ReturnType<typeof hydrateRoot> | null = null;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function renderAt(path: string) {
  Object.assign(routeTree.options, { shellComponent: Fragment });
  const router = createRouter({
    routeTree,
    context: { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(<RouterProvider router={router} />);
  return router;
}

const signedInUser: AppUser = {
  id: "candidate-1",
  email: "candidate@example.test",
  full_name: "Test Candidate",
  avatar_url: null,
  target_role: "Frontend Engineer",
  onboarded: true,
  role: "candidate",
  created_at: null,
  authentication_providers: ["email"],
  password_enabled: true,
};

afterEach(() => {
  cleanup();
  hydratedRoot?.unmount();
  hydratedRoot = null;
  if (hadShellComponent)
    Object.assign(routeTree.options, { shellComponent: originalShellComponent });
  else delete routeOptions.shellComponent;
  vi.restoreAllMocks();
});

describe("authenticated route refresh loading", () => {
  it("shows a stable privacy-safe shell while the session is verified", async () => {
    const session = deferred<AppUser | null>();
    vi.spyOn(auth, "getUser").mockReturnValue(session.promise);
    renderAt("/dashboard");

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Verifying your session and loading workspace",
    );
    const mobileHeader = screen.getByTestId("candidate-mobile-header-skeleton");
    expect(mobileHeader).toHaveClass("h-12", "md:hidden");
    expect(mobileHeader.querySelectorAll(".animate-pulse")).toHaveLength(5);
    expect(mobileHeader.parentElement?.querySelector("header")).toHaveClass("hidden", "md:flex");
    expect(mobileHeader.parentElement?.querySelector("main")).toHaveClass("px-3", "py-5");
    expect(screen.queryByText("Find the right opportunities,")).not.toBeInTheDocument();
    expect(screen.queryByText("Test Candidate")).not.toBeInTheDocument();

    await act(async () => session.resolve(signedInUser));
    expect(await screen.findByText("Find the right opportunities,")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("redirects an expired session to sign-in without exposing protected content", async () => {
    const session = deferred<AppUser | null>();
    vi.spyOn(auth, "getUser").mockReturnValue(session.promise);
    const router = renderAt("/dashboard");

    expect(await screen.findByRole("status")).toBeInTheDocument();
    await act(async () => session.resolve(null));
    await waitFor(() => expect(router.state.location.pathname).toBe("/auth"));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.queryByText("Find the right opportunities,")).not.toBeInTheDocument();
  });

  it("hydrates the authenticated refresh shell without a server/client fallback mismatch", async () => {
    const session = deferred<AppUser | null>();
    vi.spyOn(auth, "getUser")
      .mockResolvedValueOnce(signedInUser)
      .mockReturnValue(session.promise);
    vi.spyOn(auth, "onChange").mockReturnValue(() => undefined);
    Object.assign(routeTree.options, { shellComponent: Fragment });

    const serverRouter = createRouter({
      routeTree,
      context: { queryClient: new QueryClient() },
      history: createMemoryHistory({ initialEntries: ["/dashboard"] }),
    });
    await serverRouter.load();
    const markup = renderToString(<RouterProvider router={serverRouter} />);
    expect(markup).toContain('data-testid="candidate-mobile-header-skeleton"');

    const clientRouter = createRouter({
      routeTree,
      context: { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
      history: createMemoryHistory({ initialEntries: ["/dashboard"] }),
    });
    const container = document.createElement("div");
    container.innerHTML = markup;
    document.body.append(container);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await act(async () => {
      hydratedRoot = hydrateRoot(container, <RouterProvider router={clientRouter} />);
      await Promise.resolve();
    });

    expect(container.querySelector("[data-testid=candidate-mobile-header-skeleton]")).toBeInTheDocument();
    expect(consoleError.mock.calls.flat().join(" ")).not.toMatch(/hydration failed|did not match/i);

    await act(async () => session.resolve(signedInUser));
    expect(await screen.findByText("Find the right opportunities,")).toBeInTheDocument();
    expect(consoleError.mock.calls.flat().join(" ")).not.toMatch(/hydration failed|did not match/i);
  });
});
