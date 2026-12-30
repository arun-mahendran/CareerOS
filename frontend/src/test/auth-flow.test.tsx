import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { Fragment } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";

import { routeTree } from "@/routeTree.gen";
import { auth, type AppUser } from "@/services/backend";

const routeOptions = routeTree.options as typeof routeTree.options & { shellComponent?: unknown };
const hadShellComponent = Object.prototype.hasOwnProperty.call(routeTree.options, "shellComponent");
const originalShellComponent = routeOptions.shellComponent;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function renderAt(path: string) {
  Object.assign(routeTree.options, { shellComponent: Fragment });
  const router = createRouter({
    routeTree,
    context: { queryClient: new QueryClient() },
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

beforeEach(() => {
  vi.spyOn(toast, "error").mockReturnValue(1);
});

afterEach(() => {
  cleanup();
  if (hadShellComponent) Object.assign(routeTree.options, { shellComponent: originalShellComponent });
  else delete routeOptions.shellComponent;
  vi.restoreAllMocks();
});

describe("sign-in progress", () => {
  it("keeps the email button pending through session lookup and dashboard navigation", async () => {
    const signIn = deferred<void>();
    vi.spyOn(auth, "signIn").mockReturnValue(signIn.promise);
    vi.spyOn(auth, "getUser")
      .mockResolvedValueOnce(null)
      .mockResolvedValue(signedInUser);
    const router = renderAt("/auth");

    await screen.findByRole("button", { name: "Sign in" });
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "candidate@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "correct horse battery staple" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    fireEvent.click(screen.getByRole("button", { name: "Signing in..." }));

    expect(screen.getByRole("status")).toHaveTextContent("Signing in...");
    expect(screen.getByRole("button", { name: "Signing in..." })).toBeDisabled();
    expect(auth.signIn).toHaveBeenCalledOnce();

    await act(async () => signIn.resolve());
    await waitFor(() => expect(router.state.location.pathname).toBe("/dashboard"));
  });

  it("restores the email action and keeps credentials after a failed login", async () => {
    vi.spyOn(auth, "signIn").mockRejectedValue(new Error("Email or password is incorrect."));
    vi.spyOn(auth, "getUser").mockResolvedValue(null);
    renderAt("/auth");

    await screen.findByRole("button", { name: "Sign in" });
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "candidate@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "wrong-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("button", { name: "Sign in" })).toBeEnabled();
    expect(screen.getByLabelText("Email address")).toHaveValue("candidate@example.test");
    expect(screen.getByLabelText("Password")).toHaveValue("wrong-password");
    expect(toast.error).toHaveBeenCalledWith("Email or password is incorrect.");
  });

  it("shows Google connection progress and blocks repeated clicks", async () => {
    const google = deferred<void>();
    vi.spyOn(auth, "google").mockReturnValue(google.promise);
    vi.spyOn(auth, "getUser").mockResolvedValue(null);
    renderAt("/auth");

    const button = await screen.findByRole("button", { name: "Continue with Google" });
    fireEvent.click(button);
    const pendingButton = screen.getByRole("button", { name: "Connecting to Google..." });
    fireEvent.click(pendingButton);

    expect(pendingButton).toBeDisabled();
    expect(auth.google).toHaveBeenCalledOnce();

    await act(async () => google.reject(new Error("Google sign-in failed.")));
    expect(await screen.findByRole("button", { name: "Continue with Google" })).toBeEnabled();
    expect(toast.error).toHaveBeenCalledWith("Google sign-in failed.");
  });

  it("shows callback progress until the returned session is ready to navigate", async () => {
    const session = deferred<AppUser | null>();
    vi.spyOn(auth, "completeGoogle").mockResolvedValue(undefined);
    vi.spyOn(auth, "getUser").mockReturnValue(session.promise);
    const router = renderAt("/auth?code=oauth-code");

    expect(await screen.findByText("Connecting to Google...", { selector: "div" })).toBeInTheDocument();
    await act(async () => session.resolve(signedInUser));
    await waitFor(() => expect(router.state.location.pathname).toBe("/dashboard"));
  });

  it("restores the sign-in controls when Google sign-in is canceled", async () => {
    vi.spyOn(auth, "getUser").mockResolvedValue(null);
    renderAt("/auth?error=access_denied");

    expect(await screen.findByRole("button", { name: "Continue with Google" })).toBeEnabled();
    expect(toast.error).toHaveBeenCalledWith("Google sign-in didn't complete. Please try again.");
  });
});
