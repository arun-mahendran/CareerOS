import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { Fragment } from "react";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { routeTree } from "@/routeTree.gen";
import { auth } from "@/services/backend";

const routeOptionsWithShell = routeTree.options as typeof routeTree.options & {
  shellComponent?: unknown;
};
const hadShellComponent = Object.prototype.hasOwnProperty.call(routeTree.options, "shellComponent");
const originalShellComponent = routeOptionsWithShell.shellComponent;
let hydratedRoot: ReturnType<typeof hydrateRoot> | null = null;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

afterEach(() => {
  cleanup();
  hydratedRoot?.unmount();
  hydratedRoot = null;
  if (hadShellComponent) {
    Object.assign(routeTree.options, { shellComponent: originalShellComponent });
  } else {
    delete routeOptionsWithShell.shellComponent;
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("hydrates the same neutral action cluster without an auth or PWA mismatch", async () => {
  const session = deferred<boolean>();
  vi.spyOn(auth, "onChange").mockReturnValue(() => undefined);
  vi.spyOn(auth, "hasSession").mockReturnValue(session.promise);
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  );
  Object.assign(routeTree.options, { shellComponent: Fragment });
  const router = createRouter({
    routeTree,
    context: { queryClient: new QueryClient() },
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  await router.load();
  const container = document.createElement("div");
  container.innerHTML = renderToString(<RouterProvider router={router} />);
  document.body.append(container);
  const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

  await act(async () => {
    hydratedRoot = hydrateRoot(container, <RouterProvider router={router} />);
    await Promise.resolve();
  });

  expect(container.querySelector("[data-testid=navbar-actions-placeholder]")).toBeInTheDocument();
  expect(error.mock.calls.flat().join(" ")).not.toMatch(/hydration|did not match/i);
});

it.each([
  {
    name: "browser logged out",
    authenticated: false,
    standalone: false,
    actions: ["Get App", "Sign in", "Get started"],
  },
  {
    name: "browser logged in",
    authenticated: true,
    standalone: false,
    actions: ["Get App", "Open workspace"],
  },
  {
    name: "installed PWA logged out",
    authenticated: false,
    standalone: true,
    actions: ["Sign in", "Get started"],
  },
  {
    name: "installed PWA logged in",
    authenticated: true,
    standalone: true,
    actions: ["Open workspace"],
  },
])("renders stable navbar action slots and reveals the correct action group together for $name", async ({ authenticated, standalone, actions }) => {
  const session = deferred<boolean>();
  vi.spyOn(auth, "onChange").mockReturnValue(() => undefined);
  vi.spyOn(auth, "hasSession").mockReturnValue(session.promise);
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: query === "(display-mode: standalone)" && standalone,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );

  Object.assign(routeTree.options, { shellComponent: Fragment });
  const router = createRouter({
    routeTree,
    context: { queryClient: new QueryClient() },
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  const { container } = render(<RouterProvider router={router} />);
  await waitFor(() => expect(container.querySelector("header")).not.toBeNull());
  const header = container.querySelector("header");

  expect(header).not.toHaveClass("invisible");
  expect(header?.querySelector('a[href="#preview"]')).toBeInTheDocument();
  expect(header).not.toHaveClass("animate-navbar-enter");
  expect(header?.querySelector("[data-testid=navbar-actions-placeholder]")).toBeInTheDocument();
  expect(header?.querySelector("[aria-busy]")).toHaveAttribute("aria-busy", "true");
  expect(within(header!).queryByRole("link", { name: "Sign in" })).not.toBeInTheDocument();
  expect(within(header!).queryByRole("link", { name: "Get started" })).not.toBeInTheDocument();
  expect(within(header!).queryByRole("link", { name: "Open workspace" })).not.toBeInTheDocument();

  await act(async () => {
    session.resolve(authenticated);
    await session.promise;
  });

  await waitFor(() => {
    const actionGroup = header?.querySelector("[aria-busy]");
    expect(actionGroup).toHaveAttribute("aria-busy", "false");
  });
  expect(header?.querySelector("[data-testid=navbar-actions-placeholder]")).not.toBeInTheDocument();
  for (const action of actions) {
    if (action === "Get App") {
      expect(within(header!).getByRole("button", { name: action })).toBeVisible();
    } else {
      expect(within(header!).getByRole("link", { name: action })).toBeVisible();
    }
  }
  for (const action of ["Get App", "Sign in", "Get started", "Open workspace"]) {
    if (!actions.includes(action)) {
      expect(
        within(header!).queryByRole(action === "Get App" ? "button" : "link", { name: action }),
      ).not.toBeInTheDocument();
    }
  }
});
