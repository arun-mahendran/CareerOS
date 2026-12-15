import { useEffect, useState } from "react";

import { auth } from "@/services/backend";

export type LandingAuthStatus = "loading" | "authenticated" | "anonymous";

export function useLandingAuthStatus(): LandingAuthStatus {
  const [status, setStatus] = useState<LandingAuthStatus>("loading");

  useEffect(() => {
    let active = true;
    let changedDuringRestore = false;

    const unsubscribe = auth.onChange((signedIn) => {
      changedDuringRestore = true;
      if (active) setStatus(signedIn ? "authenticated" : "anonymous");
    });

    void auth.hasSession().then(
      (signedIn) => {
        if (active && !changedDuringRestore) {
          setStatus(signedIn ? "authenticated" : "anonymous");
        }
      },
      () => {
        if (active && !changedDuringRestore) setStatus("anonymous");
      },
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return status;
}
