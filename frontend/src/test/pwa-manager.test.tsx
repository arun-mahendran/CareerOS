import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { InstallAppButton, PwaManager } from "@/components/pwa-manager";
import { requestWorkerActivation } from "@/lib/pwa-update";

function renderInstallButton() {
  return render(
    <PwaManager>
      <InstallAppButton className="install-button" />
    </PwaManager>,
  );
}

describe("PWA installation", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
  });

  it("shows manual browser instructions when the native prompt is unavailable", async () => {
    renderInstallButton();

    fireEvent.click(screen.getByRole("button", { name: "Get App" }));

    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.getByText("Add CareerOS from your browser")).toBeTruthy();
  });

  it("uses the browser prompt and offers help after the user dismisses it", async () => {
    const prompt = vi.fn().mockResolvedValue(undefined);
    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt,
      userChoice: Promise.resolve({ outcome: "dismissed" as const, platform: "web" }),
    });
    renderInstallButton();

    await act(async () => {
      window.dispatchEvent(event);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Get App" }));
      await Promise.resolve();
    });

    expect(prompt).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.getByRole("dialog")).toBeTruthy());
  });

  it("hides the install action in standalone mode", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    renderInstallButton();

    await waitFor(() => expect(screen.queryByRole("button", { name: "Get App" })).toBeNull());
  });

  it("falls back to browser installation guidance if display-mode detection fails", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => {
        throw new Error("display-mode detection unavailable");
      }),
    );
    renderInstallButton();

    expect(await screen.findByRole("button", { name: "Get App" })).toBeTruthy();
  });

  it("does not show a manual application update prompt", () => {
    renderInstallButton();

    expect(screen.queryByText(/new version of CareerOS is available/i)).toBeNull();
    expect(screen.queryByRole("button", { name: "Update now" })).toBeNull();
  });

  it("activates a waiting replacement worker automatically when an existing worker controls the page", () => {
    const postMessage = vi.fn();
    const registration = { waiting: { postMessage } } as unknown as ServiceWorkerRegistration;

    requestWorkerActivation(registration, true);

    expect(postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
  });

  it("does not skip the waiting state on first installation", () => {
    const postMessage = vi.fn();
    const registration = { waiting: { postMessage } } as unknown as ServiceWorkerRegistration;

    requestWorkerActivation(registration, false);

    expect(postMessage).not.toHaveBeenCalled();
  });
});
