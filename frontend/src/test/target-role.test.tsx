import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Fragment } from "react";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { routeTree } from "@/routeTree.gen";
import { auth } from "@/services/backend";
import { tokens } from "@/services/api";
import { profileQuery, useProfileUpdate } from "@/lib/user-data";

vi.hoisted(() => vi.stubEnv("VITE_API_URL", "https://api.example.test"));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/integrations/lovable/index", () => ({ lovable: {} }));

const frontend = "Frontend Engineer";
const backend = "Backend Engineer";
let savedRole: string;
let accountOnboarded: boolean;
let onboardingFails: boolean;
let maintenanceOnProtectedRequests: boolean;
let unrelatedServiceFailure: boolean;
let currentRole: "CANDIDATE" | "ADMIN";
let passwordEnabled: boolean;
let subscriptionPlan: "FREE" | "PREMIUM";
let client: QueryClient;
const calls: string[] = [];
const requestUrls: string[] = [];
const patch = vi.fn<(role: string) => Promise<Response>>();
const createResume = vi.fn();
let maintenanceStatusResponse: () => Promise<Response>;
let lastChangePasswordBody: Record<string, string> | null;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  savedRole = frontend;
  accountOnboarded = true;
  onboardingFails = false;
  maintenanceOnProtectedRequests = false;
  unrelatedServiceFailure = false;
  currentRole = "CANDIDATE";
  passwordEnabled = true;
  subscriptionPlan = "FREE";
  maintenanceStatusResponse = async () =>
    Response.json({
      enabled: false,
      message: null,
      estimated_return_at: null,
      support_email: null,
    });
  calls.length = 0;
  requestUrls.length = 0;
  lastChangePasswordBody = null;
  createResume.mockClear();
  auth.invalidate();
  tokens.set("test-access", "test-refresh");
  vi.spyOn(toast, "success").mockReturnValue(1);
  vi.spyOn(toast, "error").mockReturnValue(2);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  patch.mockReset().mockImplementation(async (role) => {
    savedRole = role;
    return Response.json([
      { id: "candidate", full_name: "Test", target_role: role, onboarded: true },
    ]);
  });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    requestUrls.push(url);
    calls.push(`${init.method} ${path}`);
    if (path === "/data/profiles" && init.method === "PATCH") {
      return patch(JSON.parse(String(init.body)).target_role);
    }
    if (path === "/profile/onboarding" && init.method === "POST") {
      if (onboardingFails)
        return Response.json({ error: { message: "Save failed" } }, { status: 422 });
      savedRole = JSON.parse(String(init.body)).target_role;
      accountOnboarded = true;
      return Response.json({
        target_role: savedRole,
        onboarded: true,
        full_name: "Test",
        avatar_url: null,
      });
    }
    if (path === "/data/resumes" && init.method === "POST") {
      const [resume] = JSON.parse(String(init.body)).rows;
      createResume(resume);
      return Response.json([{ ...resume, id: "test-resume" }]);
    }
    if (path === "/auth/me")
      return Response.json({
        id: "candidate",
        email: "test@example.test",
        full_name: "Test",
        role: currentRole,
        avatar_url: null,
        target_role: savedRole,
        onboarded: accountOnboarded,
        created_at: "2024-01-02T00:00:00Z",
        authentication_providers: ["google"],
        password_enabled: passwordEnabled,
      });
    if (path === "/subscription/status")
      return Response.json({
        plan: subscriptionPlan,
        subscription_status: "ACTIVE",
        total_free_credits: 10,
        used_free_credits: 2,
        reserved_free_credits: 0,
        remaining_free_credits: 8,
        analysis_allowed: true,
        upgrade_required: false,
        current_period_end: null,
      });
    if (path === "/auth/change-password" && init.method === "POST") {
      lastChangePasswordBody = JSON.parse(String(init.body)) as Record<string, string>;
      return Response.json({
        access_token: "new-access",
        refresh_token: "new-refresh",
        expires_in: 1800,
        user: {
          id: "candidate",
          email: "test@example.test",
          full_name: "Test",
          role: "CANDIDATE",
          avatar_url: null,
          target_role: savedRole,
          onboarded: true,
          password_enabled: true,
          authentication_providers: ["google"],
          created_at: "2024-01-02T00:00:00Z",
        },
      });
    }
    if (path === "/auth/delete-account" && init.method === "POST")
      return new Response(null, { status: 204 });
    if (path === "/system/maintenance") return maintenanceStatusResponse();
    if (path === "/auth/login" && init.method === "POST")
      return Response.json({ access_token: "signed-in", refresh_token: "refresh-token" });
    if (path === "/subscription/status") return Response.json({ plan: "FREE" });
    if (path === "/notifications/unread-count") return Response.json({ count: 0 });
    if (path === "/opportunities" && maintenanceOnProtectedRequests)
      return Response.json(
        {
          error: {
            status: 503,
            message: "Maintenance active",
            code: "MAINTENANCE_MODE",
            details: {
              enabled: true,
              message: "Scheduled maintenance",
              estimated_return_at: null,
              support_email: null,
            },
          },
        },
        { status: 503 },
      );
    if (path === "/opportunities" && unrelatedServiceFailure)
      return Response.json(
        {
          error: { status: 503, message: "Temporary service failure", code: "SERVICE_UNAVAILABLE" },
        },
        { status: 503 },
      );
    if (path === "/opportunities") return Response.json({ items: [], total: 0, page_size: 100 });
    if (path === "/data/user_skills") return Response.json([{ skill: "React", level: 3 }]);
    return Response.json([]);
  });
});

afterEach(() => {
  cleanup();
  client.clear();
  tokens.clear();
  auth.invalidate();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function page(path = "/dashboard") {
  // jsdom already provides the document. Keep the real route guards and providers.
  Object.assign(routeTree.options, { shellComponent: Fragment });
  const router = createRouter({
    routeTree,
    context: { queryClient: client },
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  return { ...render(<RouterProvider router={router} />), router };
}

function dashboard() {
  return page("/dashboard");
}

it("renders landing pricing without plan requests on mount, remount, or pricing navigation", async () => {
  maintenanceStatusResponse = async () =>
    Response.json({
      enabled: true,
      message: "Scheduled maintenance",
      estimated_return_at: null,
      support_email: null,
    });
  const first = page("/");
  expect(
    await screen.findByRole("heading", { name: "Invest in your next career move." }),
  ).toBeVisible();
  expect(screen.getByRole("heading", { name: "CareerOS Free" })).toBeVisible();
  expect(screen.getByText("\u20b90")).toBeVisible();
  expect(screen.getByRole("heading", { name: "CareerOS Premium" })).toBeVisible();
  expect(screen.getByText("\u20b999")).toBeVisible();
  expect(screen.getByText("3 free resume analyses")).toBeVisible();
  expect(screen.getByText("Interview scheduling and reminders")).toBeVisible();
  expect(screen.getByText("Unlimited AI resume analysis")).toBeVisible();
  expect(screen.getByText("Job-specific skill gap analysis")).toBeVisible();
  expect(screen.getByText("Personalized company compatibility")).toBeVisible();
  expect(screen.queryByText("Advanced ATS analysis")).toBeNull();
  expect(screen.queryByText("Job-specific resume optimization")).toBeNull();
  expect(screen.queryByText("AI resume content enhancement")).toBeNull();
  expect(calls.filter((call) => call.includes("/subscription/plans"))).toHaveLength(0);

  const pricingLink = document.querySelector('a[href="#pricing"]');
  expect(pricingLink).not.toBeNull();
  fireEvent.click(pricingLink!);
  expect(calls.filter((call) => call.includes("/subscription/plans"))).toHaveLength(0);
  first.unmount();

  const refreshed = page("/");
  expect(
    await screen.findByRole("heading", { name: "Invest in your next career move." }),
  ).toBeVisible();
  expect(calls.filter((call) => call.includes("/subscription/plans"))).toHaveLength(0);
  refreshed.unmount();
}, 15_000);

it("keeps static landing pricing visible when the backend is unavailable", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Backend unavailable")));
  page("/");
  expect(
    await screen.findByRole("heading", { name: "Invest in your next career move." }),
  ).toBeVisible();
  expect(screen.getByRole("heading", { name: "CareerOS Premium" })).toBeVisible();
  expect(
    screen.queryByText(/Plan details are unavailable|Loading current plan details/),
  ).not.toBeInTheDocument();
});

function authPage(path = "/auth") {
  tokens.clear();
  auth.invalidate();
  return page(path);
}

function onboardingPage() {
  Object.assign(routeTree.options, { shellComponent: Fragment });
  const router = createRouter({
    routeTree,
    context: { queryClient: client },
    history: createMemoryHistory({ initialEntries: ["/onboarding"] }),
  });
  return { ...render(<RouterProvider router={router} />), router };
}

it("completes onboarding only after the backend confirms the selected role", async () => {
  accountOnboarded = false;
  const { router } = onboardingPage();
  fireEvent.click(await screen.findByRole("button", { name: "Backend Engineer" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue to CareerOS" }));

  expect(await trigger(backend)).toBeVisible();
  expect(router.state.location.pathname).toBe("/dashboard");
  expect(within(screen.getByRole("complementary")).getByText(backend)).toBeVisible();
  expect(calls.filter((call) => call === "POST /profile/onboarding")).toHaveLength(1);
});

it("keeps new candidates on onboarding when the role save fails", async () => {
  accountOnboarded = false;
  onboardingFails = true;
  const { router } = onboardingPage();
  fireEvent.click(await screen.findByRole("button", { name: "Backend Engineer" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue to CareerOS" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Your selection wasn’t saved");
  expect(router.state.location.pathname).toBe("/onboarding");
  expect(savedRole).toBe(frontend);
  expect(accountOnboarded).toBe(false);
});

it("does not check maintenance on landing, authenticated refresh, or authenticated navigation", async () => {
  const view = page("/");
  expect(
    await screen.findByRole("heading", {
      name: /Organize your job search and grow with a clear plan\./i,
    }),
  ).toBeVisible();
  expect(calls.some((call) => call.includes("/system/maintenance"))).toBe(false);

  cleanup();
  client.clear();
  calls.length = 0;
  const authenticated = dashboard();
  expect(await screen.findByText(/build the right skills/)).toBeVisible();
  await act(() => authenticated.router.navigate({ to: "/jobs" }));
  expect(calls.filter((call) => call.includes("/system/maintenance"))).toHaveLength(0);
  expect(screen.queryByText(/Checking CareerOS status/)).not.toBeInTheDocument();
  view.unmount();
});

it("loads only the three dashboard job cards", async () => {
  dashboard();
  await waitFor(() => expect(requestUrls.some((url) => new URL(url).pathname === "/opportunities")).toBe(true));
  const opportunityRequests = requestUrls.filter((url) => new URL(url).pathname === "/opportunities");
  expect(opportunityRequests).toHaveLength(1);
  expect(new URL(opportunityRequests[0]!).searchParams.get("page_size")).toBe("3");
});

it("checks maintenance on login and registration before allowing auth requests", async () => {
  const view = authPage();
  await screen.findByRole("heading", { name: "Sign in to CareerOS" });
  expect(calls.filter((call) => call === "GET /system/maintenance")).toHaveLength(1);

  fireEvent.click(screen.getByRole("button", { name: "Create an account" }));
  expect(await screen.findByRole("heading", { name: "Create your workspace" })).toBeVisible();
  expect(calls.filter((call) => call === "GET /system/maintenance")).toHaveLength(1);
  view.unmount();
});

it("keeps the login form available when pre-auth maintenance status is enabled", async () => {
  maintenanceStatusResponse = async () =>
    Response.json({
      enabled: true,
      message: "Scheduled maintenance",
      estimated_return_at: null,
      support_email: null,
    });
  authPage();
  expect(await screen.findByRole("heading", { name: "Sign in to CareerOS" })).toBeVisible();
  expect(
    screen.queryByRole("heading", { name: "CareerOS is temporarily unavailable" }),
  ).not.toBeInTheDocument();
  expect(screen.getByLabelText("Email address")).toBeVisible();
  expect(screen.getByLabelText("Password")).toBeVisible();
});

it("does not request maintenance status on successful authentication or authenticated navigation", async () => {
  authPage();
  await screen.findByRole("heading", { name: "Sign in to CareerOS" });
  const statusCallsBeforeLogin = calls.filter((call) => call === "GET /system/maintenance").length;
  fireEvent.change(screen.getByLabelText("Email address"), {
    target: { value: "test@example.test" },
  });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "password123" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

  expect(await screen.findByText(/build the right skills/)).toBeVisible();
  expect(calls.filter((call) => call === "GET /system/maintenance")).toHaveLength(
    statusCallsBeforeLogin,
  );
});

it("shows the maintenance page after an authenticated protected request reports MAINTENANCE_MODE", async () => {
  maintenanceOnProtectedRequests = true;
  dashboard();
  expect(
    await screen.findByRole("heading", { name: "CareerOS is temporarily unavailable" }),
  ).toBeVisible();
  expect(calls.filter((call) => call === "GET /system/maintenance")).toHaveLength(0);
});

it("shows the save warning only when maintenance rejects a user save before the handler", async () => {
  patch.mockResolvedValueOnce(
    Response.json(
      {
        error: {
          status: 503,
          message: "Maintenance active",
          code: "MAINTENANCE_MODE",
          details: {
            enabled: true,
            message: "Scheduled maintenance",
            rejected_before_handler: true,
          },
        },
      },
      { status: 503 },
    ),
  );
  dashboard();
  await selectBackend();

  expect(
    await screen.findByText(
      "Your last action could not be saved due to maintenance. Please try again once CareerOS is available.",
    ),
  ).toBeVisible();
  expect(toast.error).not.toHaveBeenCalled();
});

it("does not treat an unrelated 503 as maintenance", async () => {
  unrelatedServiceFailure = true;
  dashboard();
  expect(await screen.findByText(/build the right skills/)).toBeVisible();
  expect(
    screen.queryByRole("heading", { name: "CareerOS is temporarily unavailable" }),
  ).not.toBeInTheDocument();
});

it("does not check maintenance when opening an admin page", async () => {
  currentRole = "ADMIN";
  page("/admin");
  expect(
    await screen.findByText("Platform health across sources, jobs and notifications."),
  ).toBeVisible();
  expect(calls.filter((call) => call === "GET /system/maintenance")).toHaveLength(0);
  expect(screen.queryByTestId("candidate-mobile-header")).not.toBeInTheDocument();
});

it("keeps the admin mobile drawer full-height with a scrollable navigation and anchored profile", async () => {
  currentRole = "ADMIN";
  page("/admin");
  const opener = await screen.findByRole("button", { name: "Open navigation" });
  fireEvent.click(opener);

  const drawer = await screen.findByRole("dialog", { name: "Admin navigation" });
  expect(drawer).toHaveClass("h-dvh", "min-h-0", "flex-col", "overflow-hidden");
  expect(drawer).toHaveClass("pb-[calc(1rem+env(safe-area-inset-bottom))]");

  const navigation = within(drawer).getByRole("navigation");
  expect(navigation).toHaveClass("flex-1", "min-h-0", "overflow-y-auto", "overscroll-contain");
  expect(within(navigation).getByText("Job ecosystem")).toHaveClass("text-xs", "leading-4", "mb-2");
  expect(within(navigation).getByRole("link", { name: "Dashboard" })).toHaveClass("h-11", "text-[15px]");
  expect(drawer.querySelector(".mt-auto")).toHaveClass("shrink-0", "border-t");
});

it("keeps mobile candidate navigation and account actions in one header row", async () => {
  dashboard();
  const mobile = await screen.findByTestId("candidate-mobile-header");
  expect(mobile).toHaveClass("h-12", "md:hidden");
  expect(within(mobile).getByRole("link", { name: "Search CareerOS" })).toHaveAttribute("href", "/jobs");
  expect(within(mobile).getByRole("link", { name: "Notifications" })).toHaveAttribute("href", "/notifications");
  expect(within(mobile).getByRole("button", { name: "Open profile menu" })).toBeInTheDocument();
  fireEvent.click(within(mobile).getByRole("button", { name: "Open navigation" }));
  const drawer = await screen.findByRole("dialog", { name: "CareerOS navigation" });
  expect(within(drawer).getByRole("button", { name: "Open CareerOS AI assistant" })).toBeInTheDocument();
  expect(within(drawer).getByRole("link", { name: "Tailor Resume" })).toHaveAttribute("href", "/resumes");
  const navigation = within(drawer).getByRole("navigation", { name: "Primary navigation" });
  expect(navigation).toHaveClass("gap-4", "overflow-y-auto");
  expect(within(navigation).getByText("Navigate").parentElement).toHaveClass("text-xs", "mb-2");
  expect(within(navigation).getByRole("link", { name: "Overview" })).toHaveClass("h-11", "text-[15px]", "font-medium", "gap-3");
  fireEvent.keyDown(drawer, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "CareerOS navigation" })).not.toBeInTheDocument());
});

it("keeps the mobile profile actions available from the avatar", async () => {
  dashboard();
  const mobile = await screen.findByTestId("candidate-mobile-header");
  fireEvent.keyDown(within(mobile).getByRole("button", { name: "Open profile menu" }), { key: "Enter" });
  expect(await screen.findByRole("menuitem", { name: "My profile" })).toBeInTheDocument();
  expect(screen.getByRole("menuitem", { name: "Sign out" })).toBeInTheDocument();
});

it("opens the AI assistant from mobile navigation", async () => {
  dashboard();
  const mobile = await screen.findByTestId("candidate-mobile-header");
  fireEvent.click(within(mobile).getByRole("button", { name: "Open navigation" }));
  const drawer = await screen.findByRole("dialog", { name: "CareerOS navigation" });
  fireEvent.click(within(drawer).getByRole("button", { name: "Open CareerOS AI assistant" }));
  expect(await screen.findByRole("dialog", { name: /CareerOS AI/ })).toBeInTheDocument();
});

const trigger = (role: string) =>
  screen.findByRole("button", { name: `Target role: ${role}. Change target role` });

async function selectBackend() {
  fireEvent.keyDown(await trigger(frontend), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: backend }));
}

it("synchronizes the shell, readiness and roadmap with one PATCH and survives a cold start", async () => {
  const view = dashboard();
  await screen.findByText("13% Ready");
  expect(screen.getByText("Career readiness").parentElement).toHaveTextContent("8%");
  await waitFor(() => expect(client.isFetching()).toBe(0));
  calls.length = 0;
  await selectBackend();
  expect(await trigger(backend)).toHaveTextContent(backend);
  expect(within(screen.getByRole("complementary")).getByText(backend)).toBeVisible();
  const main = within(screen.getByRole("main"));
  expect(main.getByText(backend)).toBeVisible();
  expect(main.getByText("Node.js")).toBeVisible();
  expect(main.getByText("Not assessed")).toBeVisible();
  expect(main.getByText("Career readiness").parentElement).toHaveTextContent("0%");
  expect(screen.getByRole("banner")).toHaveTextContent("Not assessed");
  expect(toast.success).toHaveBeenCalledWith(`Target role set to ${backend}`);
  expect((await auth.getUser())?.target_role).toBe(backend);
  expect(calls).toEqual(["PATCH /data/profiles"]);
  await act(() => view.router.navigate({ to: "/roadmap" }));
  expect(await screen.findByText(`${backend} Roadmap`)).toBeVisible();
  expect(screen.getByText(`Build a portfolio project for ${backend}`)).toBeVisible();
  view.unmount();
  client.clear();
  auth.invalidate();
  dashboard();
  expect(await trigger(backend)).toHaveTextContent(backend);
}, 15000);

it("keeps profile edits in sync and uses the confirmed role for new resumes", async () => {
  const { router } = dashboard();
  await trigger(frontend);
  await act(() => router.navigate({ to: "/profile" }));
  expect(await screen.findByRole("heading", { name: "Profile & Account" })).toBeVisible();
  expect(screen.getByText("Email and password + Google")).toBeVisible();
  expect(screen.getByText("Member since").parentElement).toHaveTextContent("2024");
  const name = await screen.findByLabelText("Full name");
  fireEvent.change(name, { target: { value: "Draft" } });
  await selectBackend();
  await waitFor(() => expect(screen.getByLabelText("Target role")).toHaveValue(backend));
  expect(name).toHaveValue("Draft");
  fireEvent.change(screen.getByLabelText("Target role"), { target: { value: "Data Engineer" } });
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await trigger("Data Engineer");
  await act(() => router.navigate({ to: "/resumes" }));
  fireEvent.click(await screen.findByRole("button", { name: "New resume" }));
  fireEvent.click(await screen.findByRole("button", { name: "Create resume" }));
  await waitFor(() =>
    expect(createResume).toHaveBeenCalledWith(
      expect.objectContaining({ target_role: "Data Engineer" }),
    ),
  );
}, 15000);

it("shows compact plan badges and accurate security details for both account types", async () => {
  subscriptionPlan = "PREMIUM";
  passwordEnabled = true;
  const premiumView = dashboard();
  await act(() => premiumView.router.navigate({ to: "/profile" }));
  const premiumPlanRow = await screen.findByText("Current plan");
  expect(within(premiumPlanRow.parentElement!).getByText("Premium")).toBeVisible();
  expect(screen.getByText("Email and password + Google")).toBeVisible();
  expect(screen.getByText("Update your password to keep your account secure.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Change password" })).toBeVisible();
  expect(screen.queryByText(/managed through the secure password reset flow/i)).toBeNull();
  premiumView.unmount();
  client.clear();
  auth.invalidate();

  subscriptionPlan = "FREE";
  passwordEnabled = false;
  const freeView = dashboard();
  await act(() => freeView.router.navigate({ to: "/profile" }));
  const freePlanRow = await screen.findByText("Current plan");
  expect(within(freePlanRow.parentElement!).getByText("Free")).toBeVisible();
  expect(screen.getByText("Google")).toBeVisible();
  expect(screen.getByText("Your connected Google account is used to sign in.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Change password" })).toBeNull();
  freeView.unmount();
}, 15000);

it("shows saved theme choices and actual billing and connected account details in Settings", async () => {
  localStorage.setItem("careeros-theme", "light");
  subscriptionPlan = "PREMIUM";
  const premiumView = dashboard();
  await act(() => premiumView.router.navigate({ to: "/settings" }));

  expect(await screen.findByRole("heading", { name: "Preferences" })).toBeVisible();
  expect(screen.getByText("Customize your CareerOS experience.")).toBeVisible();
  expect(screen.getByRole("radio", { name: /Light/ })).toBeChecked();
  expect(screen.getByRole("radio", { name: /Dark/ })).toBeInTheDocument();
  expect(screen.getByRole("radio", { name: /System default/ })).toBeInTheDocument();
  expect(screen.getAllByRole("radio").map((radio) => (radio as HTMLInputElement).value)).toEqual([
    "system",
    "light",
    "dark",
  ]);
  expect(screen.queryByText("A bright, clear workspace")).toBeNull();
  expect(screen.queryByText("Easy on the eyes in low light")).toBeNull();
  expect(screen.queryByText("Match this device's appearance")).toBeNull();
  const darkThemeCard = screen.getByRole("radio", { name: /Dark/ }).parentElement;
  expect(darkThemeCard?.querySelector("span.inline-flex.size-4.shrink-0.rounded-full")).toHaveClass(
    "size-4",
    "shrink-0",
    "rounded-full",
  );
  expect(darkThemeCard?.querySelector("[aria-hidden='true']")).toHaveClass(
    "hidden",
    "h-[46px]",
    "sm:flex",
  );
  expect(screen.getByText("CareerOS Premium")).toBeVisible();
  expect(screen.getByText("Active")).toBeVisible();
  expect(screen.getByText("Email and password")).toBeVisible();
  expect(screen.getByText("Google")).toBeVisible();
  expect(screen.queryByText("Google Calendar")).toBeNull();
  expect(screen.getByRole("link", { name: "Manage subscription" })).toHaveAttribute(
    "href",
    "/premium",
  );
  expect(screen.getByRole("link", { name: /Manage account/ })).toHaveAttribute("href", "/profile");

  fireEvent.click(screen.getByRole("radio", { name: /System default/ }));
  expect(localStorage.getItem("careeros-theme")).toBe("system");
  premiumView.unmount();
  localStorage.clear();
  client.clear();
  auth.invalidate();

  subscriptionPlan = "FREE";
  passwordEnabled = false;
  localStorage.setItem("careeros-theme", "light");
  const freeView = dashboard();
  await act(() => freeView.router.navigate({ to: "/settings" }));
  expect(await screen.findByText("CareerOS Free")).toBeVisible();
  expect(screen.getByText("Google")).toBeVisible();
  expect(screen.queryByText("Email and password")).toBeNull();
  freeView.unmount();
  localStorage.clear();
}, 15000);

it("validates and submits the authenticated password change dialog", async () => {
  const { router } = dashboard();
  await trigger(frontend);
  await act(() => router.navigate({ to: "/profile" }));
  fireEvent.click(await screen.findByRole("button", { name: "Change password" }));
  const dialog = within(await screen.findByRole("dialog"));
  fireEvent.change(dialog.getByLabelText("Current password"), {
    target: { value: "OldPassword1!" },
  });
  fireEvent.change(dialog.getByLabelText("New password"), { target: { value: "NewPassword2!" } });
  expect(dialog.getByText("At least 8 characters")).toBeVisible();
  expect(dialog.getByText("One uppercase letter")).toBeVisible();
  expect(dialog.getByText("One special character")).toBeVisible();
  const submit = dialog.getByRole("button", { name: "Change password" });
  expect(submit).toBeDisabled();
  fireEvent.change(dialog.getByLabelText("Confirm new password"), {
    target: { value: "NewPassword2!" },
  });
  fireEvent.click(submit);
  await waitFor(() =>
    expect(lastChangePasswordBody).toEqual({
      current_password: "OldPassword1!",
      new_password: "NewPassword2!",
    }),
  );
  expect(toast.success).toHaveBeenCalledWith(
    "Password changed. Other sessions have been signed out.",
  );
}, 15000);

it("requires DELETE and current password before account deletion, then clears the session", async () => {
  const { router } = dashboard();
  await trigger(frontend);
  await act(() => router.navigate({ to: "/profile" }));
  fireEvent.click(await screen.findByRole("button", { name: "Delete account" }));
  const dialog = within(await screen.findByRole("dialog"));
  const submit = dialog.getByRole("button", { name: "Permanently delete account" });
  expect(submit).toBeDisabled();
  fireEvent.change(dialog.getByLabelText("Current password"), {
    target: { value: "OldPassword1!" },
  });
  fireEvent.change(dialog.getByLabelText("Type DELETE to confirm"), {
    target: { value: "DELETE" },
  });
  expect(submit).toBeEnabled();
  fireEvent.click(submit);
  await waitFor(() => expect(calls).toContain("POST /auth/delete-account"));
  await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  expect(toast.success).toHaveBeenCalledWith("Your CareerOS account has been deleted.");
}, 15000);

it("keeps role-based pages synchronized when changing roles outside the dashboard", async () => {
  const { router } = dashboard();
  await trigger(frontend);
  await act(() => router.navigate({ to: "/interviews" }));
  const setupRole = await screen.findByDisplayValue(frontend);
  await selectBackend();
  await waitFor(() => expect(setupRole).toHaveValue(backend));
  await act(() => router.navigate({ to: "/learning" }));
  expect(await screen.findByText(/Your learning path/)).toHaveTextContent(backend);
  await act(() => router.navigate({ to: "/analytics" }));
  expect(await screen.findByText("0/10")).toBeVisible();
  await act(() => router.navigate({ to: "/skills" }));
  expect(await screen.findByText(/Backend Engineer role profile/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Change target role" }));
  const dialog = within(await screen.findByRole("dialog"));
  fireEvent.click(dialog.getByText("Backend Developer"));
  fireEvent.click(dialog.getByText("Save role"));
  await trigger("Backend Developer");
  await act(() => router.navigate({ to: "/roadmap" }));
  fireEvent.click(await screen.findByRole("button", { name: "Change target role" }));
  const roadmap = within(await screen.findByRole("dialog"));
  fireEvent.click(roadmap.getByText(frontend));
  fireEvent.click(roadmap.getByText("Build roadmap"));
  expect(await trigger(frontend)).toHaveTextContent(frontend);
  expect(await screen.findByText(`${frontend} Roadmap`)).toBeVisible();
  expect(patch).toHaveBeenCalledTimes(3);
}, 15000);

it("keeps the saved role while pending and on failure, then allows a retry", async () => {
  let fail!: (response: Response) => void;
  patch.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        fail = resolve;
      }),
  );
  dashboard();
  await selectBackend();
  await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
  expect(await trigger(frontend)).toBeDisabled();
  expect(toast.success).not.toHaveBeenCalled();
  fail(new Response(null, { status: 500 }));
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  expect(await trigger(frontend)).toBeEnabled();
  expect(toast.success).not.toHaveBeenCalled();
  await selectBackend();
  expect(await trigger(backend)).toBeEnabled();
}, 15000);

it("blocks overlapping writes across selectors and ignores a late profile read", async () => {
  const old = await client.fetchQuery(profileQuery);
  let release!: (profile: typeof old) => void;
  const stale = client
    .fetchQuery({
      queryKey: profileQuery.queryKey,
      queryFn: () =>
        new Promise<typeof old>((resolve) => {
          release = resolve;
        }),
    })
    .catch(() => undefined);
  const { result, options } = profileEditors();
  act(() => {
    result.current[0].save({ target_role: frontend });
    result.current[0].save({ target_role: backend });
    result.current[1].save({ target_role: "Data Analyst" });
  });
  await waitFor(() => expect(options.onSuccess).toHaveBeenCalledWith(backend));
  release(old);
  await stale;
  expect(client.getQueryData(profileQuery.queryKey)?.target_role).toBe(backend);
  expect(patch).toHaveBeenCalledTimes(1);
  act(() => result.current[1].save({ target_role: "Data Analyst" }));
  await waitFor(() =>
    expect(client.getQueryData(profileQuery.queryKey)?.target_role).toBe("Data Analyst"),
  );
});

function profileEditors() {
  const options = { onSuccess: vi.fn(), onError: vi.fn() };
  const { result } = renderHook(
    () => [useProfileUpdate(options), useProfileUpdate(options)] as const,
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  return { result, options };
}

it.each([
  [],
  [{ id: "candidate", target_role: frontend }],
  [{ id: "other", target_role: backend }],
])("rejects an unconfirmed update %#", async (...rows) => {
  const old = await client.fetchQuery(profileQuery);
  patch.mockResolvedValueOnce(Response.json(rows));
  const { result, options } = profileEditors();
  act(() => result.current[0].save({ target_role: backend }));
  await waitFor(() => expect(options.onError).toHaveBeenCalledOnce());
  expect(options.onSuccess).not.toHaveBeenCalled();
  expect(client.getQueryData(profileQuery.queryKey)).toEqual(old);
  expect((await auth.getUser())?.target_role).toBe(frontend);
});

it("does not publish a late response into another account", async () => {
  const old = await client.fetchQuery(profileQuery);
  if (!old) throw new Error("Missing profile");
  let finish!: (response: Response) => void;
  patch.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const { result, options } = profileEditors();
  act(() => result.current[0].save({ target_role: backend }));
  await waitFor(() => expect(patch).toHaveBeenCalledOnce());
  const other = { ...old, id: "other", target_role: "Data Analyst" };
  client.setQueryData(profileQuery.queryKey, other);
  finish(Response.json([{ id: old.id, target_role: backend }]));
  await waitFor(() => expect(client.isMutating()).toBe(0));
  expect(client.getQueryData(profileQuery.queryKey)).toEqual(other);
  expect(options.onSuccess).not.toHaveBeenCalled();
});
