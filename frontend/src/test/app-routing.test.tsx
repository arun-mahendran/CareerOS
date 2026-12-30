import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../styles.css?url", () => ({ default: "/test-styles.css" }));

import { routeTree } from "@/routeTree.gen";

async function renderAt(path: string) {
  const queryClient = new QueryClient();
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  return renderToString(<RouterProvider router={router} />);
}

afterEach(() => {
  vi.restoreAllMocks();
});

// The application shell renders a complete HTML document, so verify it through
// React's server renderer instead of mounting <html> inside Testing Library's div.
describe("App routing", () => {
  it("renders the index route", async () => {
    const markup = await renderAt("/");

    expect(markup).toContain("Organize your job search and");
    expect(markup).toContain('data-testid="navbar-actions-placeholder"');
  });

  it("renders the not-found route", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const markup = await renderAt("/this-route-does-not-exist");

    expect(markup).toContain("This page isn&#x27;t on your path");
  });
});
