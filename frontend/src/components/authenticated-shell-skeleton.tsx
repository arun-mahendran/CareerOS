import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useCandidateSidebar } from "@/lib/use-candidate-sidebar";

/** A privacy-safe shell shown while an authenticated route verifies the session. */
export function AuthenticatedShellSkeleton() {
  const { collapsed } = useCandidateSidebar();

  return (
    <div className="flex h-dvh overflow-hidden bg-background" aria-busy="true">
      <span className="sr-only" role="status">
        Verifying your session and loading workspace
      </span>
      <aside
        aria-hidden="true"
        className={cn(
          "candidate-sidebar sticky top-0 hidden h-dvh shrink-0 flex-col overflow-hidden border-r bg-sidebar px-1.5 py-2.5 md:flex",
          collapsed ? "w-16" : "w-60",
        )}
      >
        <div className="flex h-9 shrink-0 items-center px-2">
          <Skeleton className={cn("h-6 bg-sidebar-accent", collapsed ? "w-6" : "w-28")} />
        </div>
        <div className="mt-6 flex flex-col gap-5 px-1">
          {[4, 5, 2, 2].map((count, group) => (
            <div key={group} className="space-y-2">
              <Skeleton className="ml-2 h-3 w-16 bg-sidebar-accent" />
              {Array.from({ length: count }, (_, item) => (
                <Skeleton
                  key={item}
                  className={cn("h-7 bg-sidebar-accent", collapsed ? "mx-auto w-8" : "w-full")}
                />
              ))}
            </div>
          ))}
        </div>
        <Skeleton className="mt-auto h-12 w-full bg-sidebar-accent" />
      </aside>

      <div className="flex h-dvh min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
        <div
          data-testid="candidate-mobile-header-skeleton"
          className="flex h-12 shrink-0 items-center gap-1 border-b px-2 md:hidden"
          aria-hidden="true"
        >
          <Skeleton className="size-11 shrink-0 rounded-md" />
          <Skeleton className="h-6 min-w-0 max-w-24 flex-1" />
          <Skeleton className="size-11 shrink-0 rounded-md" />
          <Skeleton className="size-11 shrink-0 rounded-md" />
          <Skeleton className="size-11 shrink-0 rounded-full" />
        </div>
        <header
          aria-hidden="true"
          className="sticky top-0 z-20 hidden flex-wrap items-center gap-x-4 gap-y-2 border-b bg-background/90 px-4 py-2.5 backdrop-blur-md md:flex md:px-6 lg:flex-nowrap lg:px-10 lg:py-3"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Skeleton className="h-9 w-48" />
            <Skeleton className="h-7 w-24" />
          </div>
          <div className="order-3 flex w-full flex-wrap items-center gap-2 lg:order-none lg:w-auto lg:flex-nowrap">
            <Skeleton className="h-9 min-w-0 flex-1 basis-full sm:basis-48 lg:w-52 lg:flex-none" />
            <Skeleton className="h-9 w-20" />
            <Skeleton className="h-9 w-32" />
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2 lg:order-last">
            <Skeleton className="size-8" />
            <Skeleton className="size-9 rounded-full" />
          </div>
        </header>
        <main aria-hidden="true" className="w-full min-w-0 px-3 py-5 sm:px-5 sm:py-8 md:px-10 md:py-10">
          <div className="mx-auto w-full max-w-6xl space-y-6">
            <Skeleton className="h-8 w-64" />
            <Skeleton className="h-4 w-96 max-w-full" />
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <Skeleton className="h-36" />
              <Skeleton className="h-36" />
              <Skeleton className="h-36 md:col-span-2 xl:col-span-1" />
            </div>
            <Skeleton className="h-64" />
          </div>
        </main>
      </div>
    </div>
  );
}
