import { Link } from "@tanstack/react-router";
import { useMemo, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, ChevronRight as Sep, Inbox, Search } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { adminPageEntries, adminResultRange } from "@/lib/admin-pagination";

export function AdminPage({ title, titleClassName, sub, crumbs = [], right, children, live = false }: { title: string; titleClassName?: string; sub?: string; crumbs?: { label: string; to?: string }[]; right?: ReactNode; children: ReactNode; live?: boolean }) {
  return (
    <div className="animate-rise">
      <nav aria-label="Breadcrumb" className="mb-3 flex items-center gap-1 text-xs text-muted-foreground">
        <Link to="/admin" className="hover:text-foreground">Admin</Link>
        {crumbs.map((c) => (
          <span key={c.label} className="flex items-center gap-1">
            <Sep className="size-3" />
            {c.to ? <Link to={c.to} className="hover:text-foreground">{c.label}</Link> : <span className="text-foreground">{c.label}</span>}
          </span>
        ))}
      </nav>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className={cn("text-2xl font-semibold tracking-tight", titleClassName)}>{title}</h1>
          {sub && <p className="mt-1 text-sm text-muted-foreground">{sub}</p>}
        </div>
        {right}
      </div>
      {children}
    </div>
  );
}

export function StatCard({ label, value, hint, icon: Icon, tone = "default" }: { label: string; value: ReactNode; hint?: string; icon?: React.ComponentType<{ className?: string }>; tone?: "default" | "danger" }) {
  return (
    <div className="rounded-xl border bg-card p-4 shadow-soft">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground">{label}</p>
        {Icon && <Icon className={cn("size-4", tone === "danger" ? "text-destructive" : "text-muted-foreground")} />}
      </div>
      <div
        className={cn(
          "mt-2 text-2xl font-semibold tabular-nums",
          tone === "danger" && "text-destructive",
        )}
      >
        {value}
      </div>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function Panel({ title, sub, right, children, className }: { title: string; sub?: string; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-xl border bg-card shadow-soft", className)}>
      <header className="flex items-center justify-between gap-3 border-b px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
        </div>
        {right}
      </header>
      <div>{children}</div>
    </section>
  );
}

const TONES: Record<string, string> = {
  Healthy: "bg-success/10 text-success border-success/20",
  Active: "bg-success/10 text-success border-success/20",
  Live: "bg-success/10 text-success border-success/20",
  Test: "bg-warning/15 text-warning border-warning/30",
  Unclassified: "bg-muted text-muted-foreground border-border",
  Succeeded: "bg-success/10 text-success border-success/20",
  Processed: "bg-success/10 text-success border-success/20",
  Delivered: "bg-success/10 text-success border-success/20",
  On: "bg-success/10 text-success border-success/20",
  Premium: "bg-primary/10 text-primary border-primary/20",
  New: "bg-primary/10 text-primary border-primary/20",
  Syncing: "bg-primary/10 text-primary border-primary/20",
  Updated: "bg-chart-2/10 text-chart-2 border-chart-2/20",
  Warning: "bg-warning/15 text-warning border-warning/30",
  Pending: "bg-warning/15 text-warning border-warning/30",
  Expired: "bg-warning/15 text-warning border-warning/30",
  Free: "bg-muted text-muted-foreground border-border",
  Duplicate: "bg-warning/15 text-warning border-warning/30",
  High: "bg-destructive/10 text-destructive border-destructive/20",
  Medium: "bg-warning/15 text-warning border-warning/30",
  Low: "bg-muted text-muted-foreground border-border",
  Error: "bg-destructive/10 text-destructive border-destructive/20",
  Failed: "bg-destructive/10 text-destructive border-destructive/20",
  Reported: "bg-destructive/10 text-destructive border-destructive/20",
  Suspended: "bg-destructive/10 text-destructive border-destructive/20",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium", TONES[status] ?? "bg-muted text-muted-foreground border-border")}>
      <span className={cn("size-1.5 rounded-full bg-current", status === "Syncing" && "animate-pulse")} />
      {status}
    </span>
  );
}

export function SearchInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="flex min-w-56 flex-1 items-center gap-2 rounded-lg border bg-background px-3 py-2 text-sm focus-within:ring-2 focus-within:ring-ring">
      <Search className="size-4 text-muted-foreground" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="w-full bg-transparent outline-none placeholder:text-muted-foreground" />
    </label>
  );
}

export function FilterSelect({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="rounded-lg border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
      <option value="">All {label.toLowerCase()}</option>
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );
}

export function Table({
  head,
  children,
  compact = false,
  tableClassName,
  columnWidths,
}: {
  head: string[];
  children: ReactNode;
  compact?: boolean;
  tableClassName?: string;
  columnWidths?: string[];
}) {
  return (
    <div className="min-w-0 overflow-x-auto">
      <table className={cn("w-full text-sm", tableClassName)}>
        {columnWidths && (
          <colgroup>
            {columnWidths.map((width, index) => <col key={head[index] ?? index} style={{ width }} />)}
          </colgroup>
        )}
        <thead>
          <tr className="border-b bg-surface text-left text-[11px] uppercase tracking-wide text-muted-foreground">
            {head.map((h) => <th key={h} scope="col" className={cn("whitespace-nowrap py-2.5 font-medium", compact ? "px-2.5" : "px-5")}>{h}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y">{children}</tbody>
      </table>
    </div>
  );
}

export const td = "whitespace-nowrap px-5 py-3";

export function Empty({ text = "Nothing matches these filters." }: { text?: string }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-14 text-center text-sm text-muted-foreground">
      <Inbox className="size-6" /> {text}
    </div>
  );
}

export function usePaged<T>(rows: T[], size = 8) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const cur = Math.min(page, pages);
  const slice = useMemo(() => rows.slice((cur - 1) * size, cur * size), [rows, cur, size]);
  return { slice, page: cur, pages, setPage, total: rows.length };
}

export function Pager({ page, pages, total, setPage }: { page: number; pages: number; total: number; setPage: (n: number) => void }) {
  return (
    <div className="flex items-center justify-between border-t px-5 py-3 text-xs text-muted-foreground">
      <span>{total} results · page {page} of {pages}</span>
      <div className="flex gap-1">
        <button aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded-md border p-1.5 hover:bg-muted disabled:opacity-40"><ChevronLeft className="size-3.5" /></button>
        <button aria-label="Next page" disabled={page >= pages} onClick={() => setPage(page + 1)} className="rounded-md border p-1.5 hover:bg-muted disabled:opacity-40"><ChevronRight className="size-3.5" /></button>
      </div>
    </div>
  );
}

export function AdminPagination({
  total,
  page,
  pageSize,
  itemLabel,
  onPageChange,
  pageSizeOptions,
  onPageSizeChange,
  hideNavigationWhenSinglePage = false,
}: {
  total: number;
  page: number;
  pageSize: number;
  itemLabel: string;
  onPageChange: (page: number) => void;
  pageSizeOptions?: number[];
  onPageSizeChange?: (size: number) => void;
  hideNavigationWhenSinglePage?: boolean;
}) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const { first, last } = adminResultRange(total, pageSize, page);
  const pageEntries = adminPageEntries(total, pageSize, page);
  const pageButton = "grid size-8 place-items-center rounded-md text-xs font-medium transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40";

  return (
    <div className="flex flex-col gap-3 border-t px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-muted-foreground">
        <span>Showing {first}–{last} of {total} {itemLabel}</span>
        {pageSizeOptions && onPageSizeChange && (
          <label className="flex items-center gap-2">
            Rows per page
            <select aria-label="Rows per page" value={pageSize} onChange={(event) => onPageSizeChange(Number(event.target.value))} className="h-8 rounded-md border bg-background px-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {pageSizeOptions.map((size) => <option key={size} value={size}>{size}</option>)}
            </select>
          </label>
        )}
      </div>
      {(!hideNavigationWhenSinglePage || pageCount > 1) && <nav aria-label={`${itemLabel[0]?.toUpperCase() ?? "R"}${itemLabel.slice(1)} pages`} className="flex items-center gap-1 self-end sm:self-auto">
        <button type="button" aria-label="Previous page" disabled={page <= 0} onClick={() => onPageChange(page - 1)} className={`${pageButton} border`}><ChevronLeft className="size-4" /></button>
        {pageEntries.map((entry) => typeof entry === "number" ? (
          <button key={entry} type="button" aria-label={`Page ${entry + 1}`} aria-current={page === entry ? "page" : undefined} onClick={() => onPageChange(entry)} className={`${pageButton} ${page === entry ? "bg-primary text-primary-foreground hover:bg-primary" : "text-foreground"}`}>{entry + 1}</button>
        ) : <span key={`ellipsis-${entry.ellipsisAfter}`} aria-hidden="true" className="grid size-8 place-items-center text-muted-foreground">…</span>)}
        <button type="button" aria-label="Next page" disabled={page >= pageCount - 1} onClick={() => onPageChange(page + 1)} className={`${pageButton} border`}><ChevronRight className="size-4" /></button>
      </nav>}
    </div>
  );
}

export function Confirm({ trigger, title, desc, action, onConfirm }: { trigger: ReactNode; title: string; desc: string; action: string; onConfirm: () => void }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{desc}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">{action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export const btn = "inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-1.5 text-xs font-medium transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
export const btnPrimary = "inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
