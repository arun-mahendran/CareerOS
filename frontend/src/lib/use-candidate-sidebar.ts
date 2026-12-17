import { useEffect, useLayoutEffect, useState } from "react";

export const CANDIDATE_SIDEBAR_KEY = "careeros-candidate-sidebar-collapsed";
export const ADMIN_SIDEBAR_KEY = "careeros-admin-sidebar-collapsed";
const useClientLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function useSidebarPreference(storageKey: string) {
  const [collapsed, setCollapsed] = useState(false);
  const [ready, setReady] = useState(false);
  const [animate, setAnimate] = useState(false);

  useClientLayoutEffect(() => {
    try {
      setCollapsed(localStorage.getItem(storageKey) === "true");
    } catch { /* Navigation remains usable with restricted storage. */ }
    setReady(true);
  }, [storageKey]);

  function toggle() {
    setCollapsed((previous) => {
      const next = !previous;
      try { localStorage.setItem(storageKey, String(next)); }
      catch { /* Persistence is optional. */ }
      return next;
    });
    setAnimate(true);
  }

  return { collapsed, ready, animate, toggle };
}

export function useCandidateSidebar() {
  return useSidebarPreference(CANDIDATE_SIDEBAR_KEY);
}
