import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { AdminPage, AdminPagination, Panel, Table, td, SearchInput, Empty, btn } from "@/components/admin/ui";
import { BackendRequired } from "@/components/admin/backend-required";
import { USE_API, admin, adminAnalytics, jobSources } from "@/services/backend";

export const Route = createFileRoute("/_authenticated/admin/companies/")({
  head: () => ({ meta: [{ title: "Companies — CareerOS Admin" }, { name: "description", content: "Real monitored company directory." }, { name: "robots", content: "noindex" }, { property: "og:title", content: "Companies — CareerOS Admin" }, { property: "og:description", content: "Real monitored company directory." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  component: Companies,
});

function Companies() {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(0);
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setPage(0);
      setDebouncedSearch(search.trim());
    }, 300);
    return () => window.clearTimeout(timeout);
  }, [search]);
  const offset = page * 10;
  const directory = useQuery({
    queryKey: ["admin", "companies", "page", offset, debouncedSearch],
    enabled: USE_API,
    queryFn: () => admin.companyPage({ offset, ...(debouncedSearch ? { q: debouncedSearch } : {}) }),
  });
  const metadata = useQuery({
    queryKey: ["admin", "companies", "metadata"],
    enabled: USE_API,
    queryFn: async () => ({ analytics: await adminAnalytics.jobs({ days: 30 }), sources: await jobSources.list() }),
  });
  const rows = directory.data?.items ?? [];
  const total = directory.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / 10));
  const counts = new Map(metadata.data?.analytics.by_company.map((r) => [r.name, r.jobs]) ?? []);
  const isPending = directory.isPending || metadata.isPending;
  const isError = directory.isError || metadata.isError;
  useEffect(() => {
    if (directory.data && page >= pageCount) setPage(pageCount - 1);
  }, [directory.data, page, pageCount]);
  if (!USE_API) return <BackendRequired title="Companies" sub="Employers whose official career sources CareerOS monitors." crumbs={[{ label: "Companies" }]} />;
  return (
    <AdminPage title="Companies" crumbs={[{ label: "Companies" }]} sub="Employers whose official career sources CareerOS monitors." live>
      <Panel title="Company directory" right={<span className="text-xs text-muted-foreground">{directory.data ? `${total} companies` : "Loading companies…"}</span>}>
        <div className="border-b px-5 py-3"><SearchInput value={search} onChange={setSearch} placeholder="Search companies" /></div>
        {isPending ? <Empty text="Loading real companies…" /> : isError ? <div className="p-6"><button className={btn} onClick={() => { void directory.refetch(); void metadata.refetch(); }}>Could not load companies — try again</button></div> : rows.length === 0 ? <Empty text="No companies match. Companies appear after an official board is added." /> : <Table head={["Company", "Industry", "Active jobs", "Job sources", "Actions"]}>
          {rows.map((c) => <tr key={c.id} className="hover:bg-surface">
            <td className={`${td} font-medium`}><span className="mr-2 inline-grid size-7 place-items-center rounded-md bg-accent text-xs font-semibold text-accent-foreground">{c.name[0]}</span>{c.name}</td>
            <td className={td}>{c.industry ?? "Not specified"}</td><td className={`${td} tabular-nums`}>{counts.get(c.name) ?? 0}</td>
            <td className={`${td} tabular-nums`}>{metadata.data?.sources.filter((s) => s.company_id === c.id).length ?? 0}</td>
            <td className={td}><Link to="/admin/companies/$companyId" params={{ companyId: c.id }} className={btn}>Details</Link></td>
          </tr>)}
        </Table>}
        {!isPending && !isError && (
          <AdminPagination total={total} page={page} pageSize={10} itemLabel="companies" onPageChange={setPage} />
        )}
      </Panel>
    </AdminPage>
  );
}
