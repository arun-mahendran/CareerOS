import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Download, RefreshCw, Smartphone } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PwaContext, type PwaContextValue, usePwa } from "@/components/pwa-context";

declare const __CAREEROS_BUILD_ID__: string;

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

function isStandalone() {
  const navigatorStandalone =
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  try {
    return (
      (typeof window.matchMedia === "function" &&
        window.matchMedia("(display-mode: standalone)").matches) ||
      navigatorStandalone
    );
  } catch {
    return navigatorStandalone;
  }
}

function installationInstructions() {
  const ua = navigator.userAgent;
  const isIos =
    /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  const isSafari = /Safari/i.test(ua) && !/(Chrome|CriOS|FxiOS|EdgiOS|OPiOS)/i.test(ua);

  if (isIos && isSafari) {
    return {
      title: "Add CareerOS to your Home Screen",
      steps: [
        "Tap the Share button in Safari.",
        "Choose Add to Home Screen.",
        "Tap Add to confirm.",
      ],
    };
  }
  if (isIos) {
    return {
      title: "Install CareerOS with Safari",
      steps: [
        "Open this page in Safari.",
        "Tap Share, then Add to Home Screen.",
        "Tap Add to confirm.",
      ],
    };
  }
  if (/Android/i.test(ua)) {
    return {
      title: "Install CareerOS on this device",
      steps: [
        "Open your browser menu.",
        "Choose Install app or Add to Home screen.",
        "Follow the confirmation step.",
      ],
    };
  }
  if (/(Edg|Chrome)/i.test(ua)) {
    return {
      title: "Install CareerOS on this computer",
      steps: [
        "Open the browser menu.",
        "Choose Install CareerOS or Apps → Install CareerOS.",
        "Confirm to add it to your apps.",
      ],
    };
  }
  return {
    title: "Add CareerOS from your browser",
    steps: [
      "Open the browser menu while on CareerOS.",
      "Look for Install app or Add to Home Screen.",
      "Follow your browser's confirmation step.",
    ],
  };
}

export function PwaManager({ children }: { children: ReactNode }) {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const [displayModeReady, setDisplayModeReady] = useState(false);
  const [installHelpOpen, setInstallHelpOpen] = useState(false);
  const [updateWorker, setUpdateWorker] = useState<ServiceWorker | null>(null);

  useEffect(() => {
    const updateDisplayMode = () => {
      const isRunningStandalone = isStandalone();
      setStandalone(isRunningStandalone);
      setInstalled(isRunningStandalone);
      setDisplayModeReady(true);
    };
    let displayMode: MediaQueryList | null = null;
    try {
      displayMode = window.matchMedia("(display-mode: standalone)");
    } catch {
      // Standalone detection can fall back to the browser installation guidance.
    }
    updateDisplayMode();
    const onDisplayModeChange = () => updateDisplayMode();
    const usesModernMediaListener = typeof displayMode?.addEventListener === "function";
    if (usesModernMediaListener) displayMode?.addEventListener("change", onDisplayModeChange);
    else displayMode?.addListener(onDisplayModeChange);

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
      setInstallHelpOpen(false);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);

    let active = true;
    if ("serviceWorker" in navigator && window.isSecureContext) {
      const hadController = Boolean(navigator.serviceWorker.controller);
      void navigator.serviceWorker
        .register(`/service-worker.js?v=${encodeURIComponent(__CAREEROS_BUILD_ID__)}`, {
          scope: "/",
        })
        .then((registration) => {
          if (!active) return;
          if (registration.waiting && hadController) setUpdateWorker(registration.waiting);
          registration.addEventListener("updatefound", () => {
            const installing = registration.installing;
            if (!installing) return;
            installing.addEventListener("statechange", () => {
              if (
                installing.state === "installed" &&
                registration.waiting &&
                hadController &&
                active
              ) {
                setUpdateWorker(registration.waiting);
              }
            });
          });
        })
        .catch(() => {
          // PWA support is progressive; an unavailable worker must not affect the app.
        });
    }

    return () => {
      active = false;
      if (usesModernMediaListener) displayMode?.removeEventListener("change", onDisplayModeChange);
      else displayMode?.removeListener(onDisplayModeChange);
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const value = useMemo<PwaContextValue>(
    () => ({
      canInstall: displayModeReady && !installed,
      isStandalone: standalone,
      isReady: displayModeReady,
      openInstall: () => {
        if (installPrompt) {
          void installPrompt
            .prompt()
            .then(() => installPrompt.userChoice)
            .then(({ outcome }) => {
              setInstallPrompt(null);
              if (outcome === "dismissed") setInstallHelpOpen(true);
            })
            .catch(() => setInstallHelpOpen(true));
        } else {
          setInstallHelpOpen(true);
        }
      },
    }),
    [displayModeReady, installed, standalone, installPrompt],
  );

  const instructions = typeof navigator === "undefined" ? null : installationInstructions();

  return (
    <PwaContext.Provider value={value}>
      {updateWorker && (
        <div
          role="status"
          className="fixed inset-x-3 top-[calc(env(safe-area-inset-top)+0.75rem)] z-[60] mx-auto flex max-w-xl flex-col gap-3 rounded-xl border bg-background p-4 shadow-lg sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="text-sm text-foreground">
            A new version of CareerOS is available. Save your work before updating.
          </p>
          <button
            type="button"
            className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => {
              const registration = updateWorker;
              const hadController = Boolean(navigator.serviceWorker.controller);
              if (hadController) {
                navigator.serviceWorker.addEventListener(
                  "controllerchange",
                  () => window.location.reload(),
                  { once: true },
                );
              }
              registration.postMessage({ type: "SKIP_WAITING" });
              setUpdateWorker(null);
            }}
          >
            <RefreshCw className="size-4" aria-hidden />
            Update now
          </button>
        </div>
      )}
      {children}
      <Dialog open={installHelpOpen} onOpenChange={setInstallHelpOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <div className="mb-2 grid size-10 place-items-center rounded-xl bg-accent text-primary">
              <Smartphone className="size-5" aria-hidden />
            </div>
            <DialogTitle>{instructions?.title ?? "Install CareerOS"}</DialogTitle>
            <DialogDescription>Installation options depend on your browser.</DialogDescription>
          </DialogHeader>
          <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">
            {(instructions?.steps ?? []).map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p className="rounded-lg bg-muted p-3 text-xs leading-relaxed text-muted-foreground">
            If you don't see an install option, update your browser or try Safari on iPhone and
            iPad.
          </p>
        </DialogContent>
      </Dialog>
    </PwaContext.Provider>
  );
}

export function InstallAppButton({ className = "" }: { className?: string }) {
  const { canInstall, openInstall } = usePwa();
  if (!canInstall) return null;
  return (
    <button type="button" onClick={openInstall} className={className}>
      <Download className="size-4" aria-hidden />
      <span className="max-lg:sr-only">Get App</span>
    </button>
  );
}
