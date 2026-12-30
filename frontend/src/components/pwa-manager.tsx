import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Download, Smartphone } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PwaContext, type PwaContextValue, usePwa } from "@/components/pwa-context";
import { requestWorkerActivation } from "@/lib/pwa-update";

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
    let registration: ServiceWorkerRegistration | undefined;
    let onRegistrationUpdate: (() => void) | undefined;
    const checkForUpdates = () => {
      if (document.visibilityState === "visible") void registration?.update().catch(() => {});
    };

    // Register only production assets. Dev server/HMR output must never become an
    // installable offline version or trigger repeated worker updates.
    if (import.meta.env.PROD && "serviceWorker" in navigator && window.isSecureContext) {
      void navigator.serviceWorker
        .register(`/service-worker.js?v=${encodeURIComponent(__CAREEROS_BUILD_ID__)}`, {
          scope: "/",
        })
        .then((nextRegistration) => {
          if (!active) return;
          registration = nextRegistration;
          const activateWaitingWorker = () => {
            // Activation changes the worker only. Existing pages are never reloaded,
            // so in-flight work and in-memory edits remain intact.
            if (active && registration) {
              requestWorkerActivation(registration, Boolean(navigator.serviceWorker.controller));
            }
          };
          onRegistrationUpdate = () => {
            const installing = registration?.installing;
            if (!installing) return;
            installing.addEventListener("statechange", () => {
              if (installing.state === "installed") activateWaitingWorker();
            });
          };
          activateWaitingWorker();
          registration.addEventListener("updatefound", onRegistrationUpdate);
          window.addEventListener("pageshow", checkForUpdates);
          document.addEventListener("visibilitychange", checkForUpdates);
          checkForUpdates();
        })
        .catch(() => {
          // PWA support is progressive; an unavailable worker must not affect the app.
        });
    }

    return () => {
      active = false;
      if (registration && onRegistrationUpdate) {
        registration.removeEventListener("updatefound", onRegistrationUpdate);
      }
      registration = undefined;
      window.removeEventListener("pageshow", checkForUpdates);
      document.removeEventListener("visibilitychange", checkForUpdates);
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
