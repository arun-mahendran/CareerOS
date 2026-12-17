import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { AdminPage, Panel, Table, StatusBadge, SearchInput, FilterSelect, Empty, btn } from "@/components/admin/ui";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { BackendRequired } from "@/components/admin/backend-required";
import { USE_API, admin, type AdminJobRecord } from "@/services/backend";
import { adminJobProviderName, formatAdminJobPostedDate } from "@/lib/admin-job-display";
import { adminJobPageEntries, adminJobResultRange } from "@/lib/admin-jobs-pagination";

export const Route = createFileRoute("/_authenticated/admin/jobs")({
  head: () => ({ meta: [{ title: "Jobs — CareerOS Admin" }, { name: "description", content: "Manage real aggregated job listings." }, { name: "robots", content: "noindex" }, { property: "og:title", content: "Jobs — CareerOS Admin" }, { property: "og:description", content: "Manage real aggregated job listings." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  component: Jobs,
});

function Jobs() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [status, setStatus] = useState("");
  const [pageSize, setPageSize] = useState<25 | 50 | 100>(25);
  const [page, setPage] = useState(0);
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setPage(0);
      setDebouncedSearch(search.trim());
    }, 300);
    return () => window.clearTimeout(timeout);
  }, [search]);
  const offset = page * pageSize;
  const q = useQuery({
    queryKey: ["admin", "jobs", pageSize, offset, debouncedSearch, status],
    queryFn: () => admin.jobs({
      limit: pageSize,
      offset,
      ...(debouncedSearch ? { q: debouncedSearch } : {}),
      ...(status ? { status } : {}),
    }),
    enabled: USE_API,
  });
  const jobs = q.data?.items ?? [];
  const total = q.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  useEffect(() => {
    if (q.data && page >= pageCount) setPage(pageCount - 1);
  }, [page, pageCount, q.data]);
  const expire = useMutation({
    mutationFn: (id: string) => admin.updateJob(id, { status: "EXPIRED" }),
    onSuccess: () => { toast.success("Listing marked as expired"); qc.invalidateQueries({ queryKey: ["admin", "jobs"] }); qc.invalidateQueries({ queryKey: ["opportunities"] }); },
    onError: (e) => toast.error((e as Error).message),
  });
  if (!USE_API) return <BackendRequired title="Jobs" sub="Real listings collected from official sources." crumbs={[{ label: "Jobs" }]} />;
  return (
    <AdminPage title="Jobs" crumbs={[{ label: "Jobs" }]} sub="CareerOS aggregates listings from official sources. Candidates always apply on the employer's own portal." live>
      <Panel title="All jobs" right={<span className="text-xs text-muted-foreground">{q.data ? `${total} listings` : "Loading listings…"}</span>}>
        <div className="flex flex-wrap gap-2 border-b px-5 py-3"><SearchInput value={search} onChange={setSearch} placeholder="Search title or company" /><FilterSelect label="Statuses" value={status} options={["ACTIVE", "EXPIRED"]} onChange={(value) => { setStatus(value); setPage(0); }} /></div>
        {q.isPending ? <Empty text="Loading real job listings…" /> : q.isError ? <div className="p-6"><button className={btn} onClick={() => q.refetch()}>Could not load jobs — try again</button></div> : jobs.length === 0 ? <Empty text="No real listings match these filters." /> : <>
          <div className="hidden lg:block">
            <Table
              head={["Company", "Job title", "Posted", "Source", "Status", "Actions"]}
              compact
              tableClassName="table-fixed"
              columnWidths={["170px", "auto", "120px", "110px", "100px", "80px"]}
            >
              {jobs.map((j) => <tr key={j.id} className="hover:bg-surface">
                <td className="max-w-0 whitespace-nowrap px-2.5 py-2.5 font-medium"><TruncatedText text={j.company} /></td>
                <td className="max-w-0 whitespace-nowrap px-2.5 py-2.5"><TruncatedText text={j.title} /></td>
                <td className="whitespace-nowrap px-2.5 py-2.5 text-xs text-muted-foreground">{formatAdminJobPostedDate(j.posted_at)}</td>
                <td className="whitespace-nowrap px-2.5 py-2.5 text-[11px] text-muted-foreground">{adminJobProviderName(j.source)}</td>
                <td className="whitespace-nowrap px-2.5 py-2.5"><StatusBadge status={j.status === "ACTIVE" ? "Active" : "Expired"} /></td>
                <td className="whitespace-nowrap px-2.5 py-2.5 text-center"><JobActions job={j} onExpire={() => expire.mutate(j.id)} /></td>
              </tr>)}
            </Table>
          </div>
          <div className="divide-y lg:hidden">
            {jobs.map((j) => <article key={j.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2.5 p-4">
              <div className="min-w-0">
                <TruncatedText text={j.company} className="text-xs font-medium text-muted-foreground" />
                <h2 className="mt-1 break-words text-sm font-medium leading-5">{j.title}</h2>
              </div>
              <div className="justify-self-end"><JobActions job={j} onExpire={() => expire.mutate(j.id)} /></div>
              <div className="col-span-full flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
                <span><span className="font-medium text-foreground">Posted:</span> {formatAdminJobPostedDate(j.posted_at)}</span>
                <span><span className="font-medium text-foreground">Source:</span> {adminJobProviderName(j.source)}</span>
                <StatusBadge status={j.status === "ACTIVE" ? "Active" : "Expired"} />
              </div>
            </article>)}
          </div>
        </>}
        {!q.isPending && !q.isError && (
          <JobsPagination
            total={total}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(size) => { setPageSize(size); setPage(0); }}
          />
        )}
      </Panel>
    </AdminPage>
  );
}

function JobsPagination({
  total,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: {
  total: number;
  page: number;
  pageSize: 25 | 50 | 100;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: 25 | 50 | 100) => void;
}) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const { first, last } = adminJobResultRange(total, pageSize, page);
  const visiblePages = adminJobPageEntries(total, pageSize, page);
  const pageButton = "grid size-8 place-items-center rounded-md text-xs font-medium transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40";

  return (
    <div className="flex flex-col gap-3 border-t px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-muted-foreground">
        <span>Showing {first}–{last} of {total} jobs</span>
        <label className="flex items-center gap-2">
          Rows per page
          <select aria-label="Rows per page" value={pageSize} onChange={(event) => onPageSizeChange(Number(event.target.value) as 25 | 50 | 100)} className="h-8 rounded-md border bg-background px-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {[25, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
      </div>
      <nav aria-label="Job list pages" className="flex items-center gap-1 self-end sm:self-auto">
        <button type="button" aria-label="Previous page" disabled={page <= 0} onClick={() => onPageChange(page - 1)} className={`${pageButton} border`}><ChevronLeft className="size-4" /></button>
        {visiblePages.map((number) => typeof number === "number" ? (
          <button key={number} type="button" aria-label={`Page ${number + 1}`} aria-current={page === number ? "page" : undefined} onClick={() => onPageChange(number)} className={`${pageButton} ${page === number ? "bg-primary text-primary-foreground hover:bg-primary" : "text-foreground"}`}>{number + 1}</button>
        ) : <span key={`ellipsis-${number.ellipsisAfter}`} aria-hidden="true" className="grid size-8 place-items-center text-muted-foreground">…</span>)}
        <button type="button" aria-label="Next page" disabled={page >= pageCount - 1} onClick={() => onPageChange(page + 1)} className={`${pageButton} border`}><ChevronRight className="size-4" /></button>
      </nav>
    </div>
  );
}

function JobActions({ job, onExpire }: { job: AdminJobRecord; onExpire: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={`Actions for ${job.title}`} className="grid size-8 shrink-0 place-items-center rounded-md hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <MoreHorizontal className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild><a href={job.official_url} target="_blank" rel="noreferrer" className="gap-2">View official source <ExternalLink className="size-3" /></a></DropdownMenuItem>
        {job.status === "ACTIVE" && <DropdownMenuItem onSelect={onExpire}>Mark expired</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function TruncatedText({ text, className = "" }: { text: string; className?: string }) {
  return <span className={`block min-w-0 truncate ${className}`}>{text}</span>;
}
