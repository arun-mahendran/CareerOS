import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient();
  let previousPathname: string | undefined;
  let resetAuthenticatedScroll = false;

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    getScrollRestorationKey: (location) => location.pathname,
    scrollToTopSelectors: [
      () =>
        typeof document !== "undefined" && resetAuthenticatedScroll
          ? document.querySelector('[data-scroll-restoration-id="authenticated-content"]')
          : null,
    ],
    defaultPreloadStaleTime: 0,
  });

  if (typeof window !== "undefined" && router.history) {
    previousPathname = router.latestLocation?.pathname ?? router.history.location.pathname;
    router.history.subscribe(({ location, action }) => {
      const isHistoryTraversal = ["BACK", "FORWARD", "GO"].includes(action.type);
      resetAuthenticatedScroll = !isHistoryTraversal && location.pathname !== previousPathname;
    });
    router.subscribe("onRendered", ({ toLocation }) => {
      previousPathname = toLocation.pathname;
      resetAuthenticatedScroll = false;
    });
  }

  return router;
};
