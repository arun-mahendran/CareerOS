import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronLeft, ChevronRight, Loader2, Search } from "lucide-react";
import { jobs, USE_API, type LiveJob, type LiveJobSummary } from "@/services/backend";
import { cn } from "@/lib/utils";

type Props = {
  value: string | null;
  onSelect: (job: LiveJob | null) => void;
  selectedJob?: LiveJob | null | undefined;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  companyId?: string | undefined;
  disabledJobIds?: ReadonlySet<string>;
};

const PAGE_SIZE = 25;

/** Search the server-paginated job catalog and load full details only after selection. */
export function JobSearchPicker({ value, onSelect, selectedJob, placeholder = "Search jobs by title, company, or location", className, disabled, companyId, disabledJobIds }: Props) {
  const [query, setQuery] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const resolved = useQuery({
    queryKey: ["job-details", value],
    queryFn: () => jobs.get(value!),
    enabled: Boolean(USE_API && value && !selectedJob),
    staleTime: 60_000,
  });
  const results = useQuery({
    queryKey: ["job-picker-search", searchTerm, page, companyId],
    queryFn: () => jobs.list({ q: searchTerm || undefined, page, page_size: PAGE_SIZE, sort: "newest", company_id: companyId }),
    enabled: Boolean(USE_API && open),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const currentJob = selectedJob?.id === value ? selectedJob : resolved.data;
  const searchPending = query.trim() !== searchTerm;

  useEffect(() => {
    const timer = window.setTimeout(() => setSearchTerm(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);
  useEffect(() => { setPage(1); }, [query]);

  async function choose(item: LiveJobSummary) {
    try {
      const job = await jobs.get(item.id);
      queryClient.setQueryData(["job-details", item.id], job);
      onSelect(job);
      setQuery("");
      setPage(1);
      setOpen(false);
    } catch {
      results.refetch();
    }
  }

  function clear() {
    onSelect(null);
    setQuery("");
    setPage(1);
  }

  return (
    <div className={cn("relative", className)}>
      {currentJob && !open ? (
        <div className="flex min-h-9 items-center gap-2 rounded-lg border bg-background px-3 text-sm">
          <span className="min-w-0 flex-1 truncate">{currentJob.company} — {currentJob.title}</span>
          <button type="button" className="shrink-0 text-xs text-muted-foreground underline" disabled={disabled} onClick={() => { clear(); setOpen(true); }}>Change</button>
          <button type="button" className="shrink-0 text-xs text-muted-foreground underline" disabled={disabled} onClick={clear}>Clear</button>
        </div>
      ) : (
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            disabled={disabled}
            placeholder={placeholder}
            aria-label="Search job listings"
            aria-expanded={open}
            onFocus={() => setOpen(true)}
            onChange={(event) => { setQuery(event.target.value); setPage(1); }}
            onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}
            className="h-9 w-full rounded-lg border bg-background pl-9 pr-3 text-sm outline-none placeholder:text-muted-foreground/70 focus:border-primary/40 focus:ring-2 focus:ring-ring/25"
          />
        </div>
      )}
      {open && !disabled && (
        <div className="absolute z-30 mt-1 max-h-80 w-full overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-lg">
          <div className="max-h-64 overflow-y-auto p-1" role="listbox" aria-label="Job search results">
            {!USE_API ? <p className="px-3 py-6 text-center text-sm text-muted-foreground">Job listings are unavailable.</p>
              : searchPending || results.isFetching ? <p className="flex items-center justify-center gap-2 px-3 py-6 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Searching jobs…</p>
                : results.isError ? <p className="px-3 py-6 text-center text-sm text-destructive" role="alert">Could not load jobs. Try again.</p>
                  : !results.data?.items.length ? <p className="px-3 py-6 text-center text-sm text-muted-foreground">No jobs found.</p>
                    : results.data.items.map((item) => (
                      <button type="button" role="option" aria-selected={item.id === value} aria-disabled={disabledJobIds?.has(item.id)} disabled={disabledJobIds?.has(item.id)} key={item.id} onClick={() => void choose(item)} className="flex w-full items-start gap-2 rounded-md px-3 py-2 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50">
                        {item.id === value ? <Check className="mt-0.5 size-4 shrink-0 text-primary" /> : <span className="size-4 shrink-0" />}
                        <span className="min-w-0"><span className="block truncate text-sm font-medium">{item.title}</span><span className="block truncate text-xs text-muted-foreground">{item.company} · {item.location}{disabledJobIds?.has(item.id) ? " · already tracked" : ""}</span></span>
                      </button>
                    ))}
          </div>
          {!searchPending && (results.data?.total ?? 0) > PAGE_SIZE && (
            <div className="flex items-center justify-between border-t px-2 py-1.5 text-xs text-muted-foreground">
              <button type="button" className="inline-flex h-7 items-center gap-1 rounded px-2 hover:bg-muted disabled:opacity-40" disabled={page <= 1 || results.isFetching} onClick={() => setPage((current) => Math.max(1, current - 1))}><ChevronLeft className="size-3.5" /> Previous</button>
              <span>Page {page} of {Math.ceil((results.data?.total ?? 0) / PAGE_SIZE)}</span>
              <button type="button" className="inline-flex h-7 items-center gap-1 rounded px-2 hover:bg-muted disabled:opacity-40" disabled={page * PAGE_SIZE >= (results.data?.total ?? 0) || results.isFetching} onClick={() => setPage((current) => current + 1)}>Next <ChevronRight className="size-3.5" /></button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
