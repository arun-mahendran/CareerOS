import { createContext, useContext } from "react";

export type PwaContextValue = {
  canInstall: boolean;
  isStandalone: boolean;
  isReady: boolean;
  openInstall: () => void;
};

export const PwaContext = createContext<PwaContextValue | null>(null);

export function usePwa() {
  const context = useContext(PwaContext);
  if (!context) throw new Error("usePwa must be used inside PwaManager");
  return context;
}
