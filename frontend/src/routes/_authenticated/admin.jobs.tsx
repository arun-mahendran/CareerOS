import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { ExternalLink, MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { AdminPage, Panel, Table, StatusBadge, SearchInput, FilterSelect, usePaged, Pager, Empty, btn } from "@/components/admin/ui";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { BackendRequired } from "@/components/admin/backend-required";
import { USE_API, admin, type AdminJobRecord } from "@/services/backend";
import { adminJobProviderName, formatAdminJobPostedDate } from "@/lib/admin-job-display";

export const Route = createFileRoute("/_authenticated/admin/jobs")({
  head: () => ({ meta: [{ title: "Jobs — CareerOS Admin" }, { name: "description", content: "Manage real aggregated job listings." }, { name: "robots", content: "noindex" }, { property: "og:title", content: "Jobs — CareerOS Admin" }, { property: "og:description", content: "Manage real aggregated job listings." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  component: Jobs,
});

function Jobs() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin", "jobs"], queryFn: admin.jobs, enabled: USE_API });
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const expire = useMutation({
    mutationFn: (id: string) => admin.updateJob(id, { status: "EXPIRED" }),
    onSuccess: () => { toast.success("Listing marked as expired"); qc.invalidateQueries({ queryKey: ["admin", "jobs"] }); qc.invalidateQueries({ queryKey: ["opportunities"] }); },
    onError: (e) => toast.error((e as Error).message),
  });
  const rows = useMemo(() => (q.data ?? []).filter((j) => (!search || `${j.title} ${j.company}`.toLowerCase().includes(search.toLowerCase())) && (!status || j.status === status)), [q.data, search, status]);
  const p = usePaged(rows, 10);
  if (!USE_API) return <BackendRequired title="Jobs" sub="Real listings collected from official sources." crumbs={[{ label: "Jobs" }]} />;
  return (
    <AdminPage title="Jobs" crumbs={[{ label: "Jobs" }]} sub="CareerOS aggregates listings from official sources. Candidates always apply on the employer's own portal." live>
      <Panel title="All jobs" right={<span className="text-xs text-muted-foreground">{rows.length} listings</span>}>
        <div className="flex flex-wrap gap-2 border-b px-5 py-3"><SearchInput value={search} onChange={setSearch} placeholder="Search title or company" /><FilterSelect label="Statuses" value={status} options={["ACTIVE", "EXPIRED"]} onChange={setStatus} /></div>
        {q.isPending ? <Empty text="Loading real job listings…" /> : q.isError ? <div className="p-6"><button className={btn} onClick={() => q.refetch()}>Could not load jobs — try again</button></div> : p.total === 0 ? <Empty text="No real listings match these filters." /> : <>
          <div className="hidden lg:block">
            <Table
              head={["Company", "Job title", "Posted", "Source", "Status", "Actions"]}
              compact
              tableClassName="table-fixed"
              columnWidths={["170px", "auto", "120px", "110px", "100px", "80px"]}
            >
              {p.slice.map((j) => <tr key={j.id} className="hover:bg-surface">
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
            {p.slice.map((j) => <article key={j.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2.5 p-4">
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
          <Pager {...p} /></>}
      </Panel>
    </AdminPage>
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
