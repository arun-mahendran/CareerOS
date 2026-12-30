import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { isMaintenanceRejection } from "@/services/api";
import { AlertCircle, ArrowRight, BellRing, Briefcase, CalendarDays, Check, CheckCircle2, Compass, ExternalLink, FileText, Info, KanbanSquare, List, MessagesSquare, MoreHorizontal, Pencil, Plus, Search, Send, Trash2, Trophy, X } from "lucide-react";
import { PageHeader } from "@/components/app-shell";
import { CompanyMark } from "@/components/brand";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { jobCatalogQuery } from "@/lib/job-catalog";
import { resumesQuery } from "@/lib/resume/service";
import { applicationsQuery, countPendingFollowUps, createApplication, deleteApplication, fmtDate, followUpState, JOB_TYPES, STAGE_LABEL, STAGES, updateApplication, type Application, type AppInput, type Stage } from "@/lib/applications";
import { listPendingFollowUps, type PendingFollowUp } from "@/lib/application-follow-ups";
import { calendarEvents, type CalendarEventInput, type CalendarEventRecord } from "@/services/backend";
import { cn } from "@/lib/utils";
import { AdminPagination } from "@/components/admin/ui";

export const Route = createFileRoute("/_authenticated/applications")({
  head: () => ({ meta: [{ title: "My applications — CareerOS" }, { name: "description", content: "Organize your job search, track each application's stage and stay on top of follow-ups." }, { property: "og:title", content: "My applications — CareerOS" }, { property: "og:description", content: "Organize your job search, track each application's stage and stay on top of follow-ups." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  component: Applications,
});

const btn = "inline-flex items-center gap-1.5 rounded-lg border bg-card px-3 py-2 text-sm font-medium transition-colors hover:bg-muted disabled:opacity-50";
const btnPrimary = "inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50";
const input = "w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary/40 focus:ring-2 focus:ring-ring/25";
const sel = "rounded-lg border bg-background px-2.5 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/25";
const APPLICATIONS_PAGE_SIZE = 10;

const STAGE_TONE: Record<Stage, string> = {
  saved: "bg-muted text-muted-foreground border-border",
  applied: "bg-primary/10 text-primary border-primary/20",
  assessment: "bg-chart-2/10 text-chart-2 border-chart-2/20",
  interviewing: "bg-warning/15 text-warning border-warning/30",
  offer: "bg-success/10 text-success border-success/20",
  rejected: "bg-destructive/10 text-destructive border-destructive/20",
  withdrawn: "bg-muted text-muted-foreground border-border",
};

function StageBadge({ s }: { s: Stage }) {
  return <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium", STAGE_TONE[s])}><span className="size-1.5 rounded-full bg-current" />{STAGE_LABEL[s]}</span>;
}

function FollowBadge({ a }: { a: Application }) {
  const st = followUpState(a);
  if (!st) return <span className="text-muted-foreground">—</span>;
  const map = { overdue: ["Overdue", "text-destructive"], today: ["Due today", "text-warning"], upcoming: ["Upcoming", "text-primary"], later: ["", "text-foreground"], done: ["Done", "text-success"] } as const;
  const [label, tone] = map[st];
  return <span className="whitespace-nowrap text-sm">{fmtDate(a.followUpOn)}{label && <span className={cn("ml-1.5 text-[11px] font-medium", tone)}>{label}</span>}</span>;
}

function localDateValue(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function useApps() {
  const qc = useQueryClient();
  const q = useQuery(applicationsQuery);
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["saved_jobs"] }), qc.invalidateQueries({ queryKey: ["calendar_events"] })]);
  const update = useMutation({
    mutationFn: ({ a, patch }: { a: Application; patch: Partial<AppInput> }) => updateApplication(a, patch),
    onSuccess: refresh,
    onError: (error) => { if (!isMaintenanceRejection(error)) toast.error("Couldn't save that change. Try again."); },
  });
  return { q, update, refresh };
}

function Applications() {
  const { q, update, refresh } = useApps();
  const qc = useQueryClient();
  const activityQuery = useQuery({ queryKey: ["calendar_events", "activities"], queryFn: () => calendarEvents.activities() });
  const apps = q.data ?? [];
  const activities = activityQuery.data ?? [];
  const [view, setView] = useState<"list" | "kanban">("list");
  const [form, setForm] = useState<{ open: boolean; edit?: Application | undefined }>({ open: false });
  const [detail, setDetail] = useState<string | null>(null);
  const [del, setDel] = useState<Application | null>(null);
  const [activityForm, setActivityForm] = useState<{ app: Application; kind: "INTERVIEW" | "FOLLOW_UP"; event?: CalendarEventRecord } | null>(null);
  const [pendingFollowUpsOpen, setPendingFollowUpsOpen] = useState(false);
  const [f, setF] = useState({ q: "", status: "", location: "", type: "", added: "", sort: "updated" });
  const [page, setPage] = useState(0);

  useEffect(() => { const v = localStorage.getItem("careeros_app_view"); if (v === "kanban" || v === "list") setView(v); }, []);
  const switchView = (v: "list" | "kanban") => { setView(v); localStorage.setItem("careeros_app_view", v); };
  const updateFilters = (patch: Partial<typeof f>) => { setF((current) => ({ ...current, ...patch })); setPage(0); };

  const locations = useMemo(() => [...new Set(apps.map((a) => a.location).filter(Boolean))].sort(), [apps]);
  const filtered = useMemo(() => {
    const now = Date.now();
    const days = f.added ? Number(f.added) : 0;
    const out = apps.filter((a) =>
      (!f.q || `${a.company} ${a.title}`.toLowerCase().includes(f.q.toLowerCase())) &&
      (!f.status || a.status === f.status) && (!f.location || a.location === f.location) && (!f.type || a.jobType === f.type) &&
      (!days || now - new Date(a.createdAt).getTime() <= days * 86400000));
    const nextFollow = (a: Application) => {
      const next = activities.filter((e) => e.application_id === a.id && e.activity_kind === "FOLLOW_UP" && e.activity_status === "scheduled").sort((x, y) => x.starts_at.localeCompare(y.starts_at))[0];
      const migrated = activities.some((e) => e.application_id === a.id && e.idempotency_key === `legacy-follow-up:${a.id}`);
      return next?.starts_at.slice(0, 10) ?? (!migrated && !a.followUpDone && a.followUpOn ? a.followUpOn : "9999");
    };
    return f.sort === "follow"
      ? [...out].sort((x, y) => nextFollow(x).localeCompare(nextFollow(y)))
      : [...out].sort((x, y) => y.updatedAt.localeCompare(x.updatedAt));
  }, [apps, f, activities]);
  const active = f.q || f.status || f.location || f.type || f.added;
  const pageCount = Math.max(1, Math.ceil(filtered.length / APPLICATIONS_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  useEffect(() => { if (page !== currentPage) setPage(currentPage); }, [page, currentPage]);

  const count = (s: Stage) => apps.filter((a) => a.status === s).length;
  const appActivities = (a: Application) => activities.filter((e) => e.application_id === a.id && e.activity_status === "scheduled");
  const appHasLegacyFollowUp = (a: Application) => activities.some((e) => e.application_id === a.id && e.idempotency_key === `legacy-follow-up:${a.id}`);
  const displayApps = apps.map((a) => {
    const next = appActivities(a).filter((e) => e.activity_kind === "FOLLOW_UP").sort((x, y) => x.starts_at.localeCompare(y.starts_at))[0];
    return next ? { ...a, followUpOn: localDateValue(next.starts_at), followUpDone: false, followUpNote: next.notes ?? "" }
      : appHasLegacyFollowUp(a) || a.followUpDone ? { ...a, followUpOn: "" }
        : a;
  });
  const pendingFollowUps = useMemo(() => listPendingFollowUps(apps, activities), [apps, activities]);
  const pendingFollowUpCount = countPendingFollowUps(apps, activities);
  const stats = [
    { label: "Tracked applications", value: apps.length, icon: Briefcase, tone: "bg-accent text-accent-foreground" },
    { label: "Applied", value: count("applied"), icon: Send, tone: "bg-primary/10 text-primary" },
    { label: "Interviewing", value: count("interviewing"), icon: MessagesSquare, tone: "bg-warning/15 text-warning" },
    { label: "Offers", value: count("offer"), icon: Trophy, tone: "bg-success/10 text-success" },
    { label: "Pending follow-ups", value: pendingFollowUpCount, icon: BellRing, tone: "bg-destructive/10 text-destructive" },
  ];
  const detailApp = apps.find((a) => a.id === detail) ?? null;
  const setStatus = (a: Application, s: Stage) => update.mutate({ a, patch: { status: s } }, { onSuccess: () => {
    toast.success(`Moved to ${STAGE_LABEL[s]}`);
    if (s === "interviewing" && a.status !== "interviewing") setActivityForm({ app: a, kind: "INTERVIEW" });
  } });
  const actions = { open: (a: Application) => setDetail(a.id), edit: (a: Application) => setForm({ open: true, edit: a }), remove: (a: Application) => setDel(a), setStatus,
    scheduleInterview: (a: Application) => setActivityForm({ app: a, kind: "INTERVIEW" }),
    scheduleFollowUp: (a: Application) => setActivityForm({ app: a, kind: "FOLLOW_UP" }),
  };
  const saveActivity = async (event: CalendarEventInput, existing?: CalendarEventRecord) => {
    if (existing) await calendarEvents.update(existing.id, event);
    else await calendarEvents.create(event);
    await Promise.all([qc.invalidateQueries({ queryKey: ["calendar_events"] }), qc.invalidateQueries({ queryKey: ["saved_jobs"] })]);
  };
  const updateActivity = async (event: CalendarEventRecord, patch: Partial<CalendarEventInput>) => {
    try {
      await calendarEvents.update(event.id, patch);
      if (event.activity_kind === "FOLLOW_UP" && event.idempotency_key === `legacy-follow-up:${event.application_id}` && event.application_id) {
        const application = apps.find((row) => row.id === event.application_id);
        if (application && patch.activity_status === "completed" && !application.followUpDone) {
          await updateApplication(application, { followUpDone: true });
        } else if (application && patch.activity_status === "cancelled" && application.followUpOn) {
          await updateApplication(application, { followUpOn: "", followUpDone: false });
        }
      }
    } finally {
      await Promise.all([qc.invalidateQueries({ queryKey: ["calendar_events"] }), qc.invalidateQueries({ queryKey: ["saved_jobs"] })]);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Application organizer"
        title="My Applications"
        sub="Organize your job search, track your progress, and stay prepared for your next opportunity."
        right={<div className="flex flex-wrap gap-2"><Link to="/jobs" className={btn}><Compass className="size-4" /> Explore Jobs</Link><button className={btnPrimary} onClick={() => setForm({ open: true })}><Plus className="size-4" /> Add Application</button></div>}
      />

      {q.isLoading ? (
        <div className="space-y-4"><div className="grid grid-cols-2 gap-3 lg:grid-cols-5">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-20 rounded-xl" />)}</div><Skeleton className="h-80 rounded-xl" /></div>
      ) : q.isError ? (
        <div className="flex items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-sm"><AlertCircle className="size-4 text-destructive" /> Couldn't load your applications. <button className="font-medium underline" onClick={() => q.refetch()}>Retry</button></div>
      ) : apps.length === 0 ? (
        <div className="mx-auto max-w-lg rounded-2xl border bg-card p-10 text-center shadow-soft">
          <span className="mx-auto grid size-12 place-items-center rounded-full bg-accent text-accent-foreground"><Briefcase className="size-5" /></span>
          <p className="mt-4 text-lg font-semibold">Your job-search journey starts here.</p>
          <p className="mt-1 text-sm text-muted-foreground">Save interesting jobs, record applications, and organize your progress as you move toward your next opportunity.</p>
          <div className="mt-6 flex justify-center gap-2"><Link to="/jobs" className={btnPrimary}><Compass className="size-4" /> Explore Jobs</Link><button className={btn} onClick={() => setForm({ open: true })}><Plus className="size-4" /> Add Application</button></div>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {stats.map(({ label, value, icon: Icon, tone }) => (
              label === "Pending follow-ups" ? (
                <button key={label} type="button" onClick={() => setPendingFollowUpsOpen(true)} aria-label={`Pending follow-ups: ${value}. View all`} className="flex w-full cursor-pointer items-center gap-3 rounded-xl border bg-card p-4 text-left shadow-soft transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                  <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg", tone)}><Icon className="size-4" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2"><span className="text-xl font-semibold tabular-nums leading-none">{value}</span><span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary">View all<ArrowRight className="size-3.5" /></span></span>
                    <span className="mt-1 block text-xs text-muted-foreground">{label}</span>
                  </span>
                </button>
              ) : (
                <div key={label} className="flex items-center gap-3 rounded-xl border bg-card p-4 shadow-soft">
                  <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg", tone)}><Icon className="size-4" /></span>
                  <div><p className="text-xl font-semibold tabular-nums leading-none">{value}</p><p className="mt-1 text-xs text-muted-foreground">{label}</p></div>
                </div>
              )
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-2.5 shadow-soft">
            <label className="flex min-w-0 basis-full items-center gap-2 rounded-lg border bg-background px-3 py-2 text-sm focus-within:ring-2 focus-within:ring-ring/25 sm:min-w-48 sm:basis-auto sm:flex-1">
              <Search className="size-4 text-muted-foreground" />
              <input value={f.q} onChange={(e) => updateFilters({ q: e.target.value })} placeholder="Search company or job title" className="w-full bg-transparent outline-none" />
            </label>
            <select aria-label="Status" className={sel} value={f.status} onChange={(e) => updateFilters({ status: e.target.value })}><option value="">All statuses</option>{STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}</select>
            <select aria-label="Location" className={sel} value={f.location} onChange={(e) => updateFilters({ location: e.target.value })}><option value="">All locations</option>{locations.map((l) => <option key={l}>{l}</option>)}</select>
            <select aria-label="Job type" className={sel} value={f.type} onChange={(e) => updateFilters({ type: e.target.value })}><option value="">All job types</option>{JOB_TYPES.map((l) => <option key={l}>{l}</option>)}</select>
            <select aria-label="Date added" className={sel} value={f.added} onChange={(e) => updateFilters({ added: e.target.value })}><option value="">Any date</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option></select>
            <select aria-label="Sort" className={sel} value={f.sort} onChange={(e) => updateFilters({ sort: e.target.value })}><option value="updated">Recently updated</option><option value="follow">Follow-up date</option></select>
            {active && <button className="inline-flex items-center gap-1 px-2 text-xs font-medium text-primary hover:underline" onClick={() => updateFilters({ q: "", status: "", location: "", type: "", added: "" })}><X className="size-3" /> Clear</button>}
            <div className="ml-auto flex rounded-lg border p-0.5">
              {([["list", List, "List"], ["kanban", KanbanSquare, "Kanban"]] as const).map(([v, Icon, label]) => (
                <button key={v} onClick={() => switchView(v)} aria-pressed={view === v} className={cn("inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs", view === v ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:text-foreground")}><Icon className="size-3.5" /> {label}</button>
              ))}
            </div>
          </div>

          {filtered.length === 0 ? (
            <>
              <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">No applications match these filters.</div>
              {view === "list" && <div className="rounded-xl border bg-card"><AdminPagination total={0} page={0} pageSize={APPLICATIONS_PAGE_SIZE} itemLabel="applications" onPageChange={setPage} hideNavigationWhenSinglePage /></div>}
            </>
          ) : view === "list" ? <ListView apps={filtered.map((a) => displayApps.find((x) => x.id === a.id) ?? a)} actions={actions} page={currentPage} onPageChange={setPage} /> : <KanbanView apps={filtered.map((a) => displayApps.find((x) => x.id === a.id) ?? a)} actions={actions} />}

          <p className="flex items-start gap-2 text-xs text-muted-foreground"><Info className="mt-0.5 size-3.5 shrink-0" /> CareerOS helps you organize your applications. Status information is based on your updates — employers confirm applications on their own portals.</p>
        </div>
      )}

      <AppForm open={form.open} edit={form.edit} existing={apps} onClose={() => setForm({ open: false })} onSaved={(value) => {
        refresh();
        if (form.edit && value.status === "interviewing" && form.edit.status !== "interviewing") setActivityForm({ app: { ...form.edit, ...value }, kind: "INTERVIEW" });
      }} />
      <DetailSheet a={detailApp} onClose={() => setDetail(null)} actions={actions} activities={activities.filter((e) => e.application_id === detailApp?.id && e.activity_kind)} onEditActivity={(event) => setActivityForm({ app: detailApp!, kind: event.activity_kind!, event })} onUpdateActivity={(event, patch) => updateActivity(event, patch).then(() => toast.success("Calendar activity updated")).catch(() => toast.error("Couldn't update activity."))} update={(a, patch) => update.mutate({ a, patch }, { onSuccess: () => toast.success("Saved") })} />
      <PendingFollowUpsDrawer open={pendingFollowUpsOpen} items={pendingFollowUps} onOpenChange={setPendingFollowUpsOpen}
        onDone={async (item) => {
          try {
            if (item.event) await updateActivity(item.event, { activity_status: "completed" });
            else { await updateApplication(item.application, { followUpDone: true }); await refresh(); }
            toast.success("Follow-up completed");
          } catch (error) {
            if (!isMaintenanceRejection(error)) toast.error("Couldn't complete this follow-up. Try again.");
          }
        }}
        onEdit={(item) => {
          setPendingFollowUpsOpen(false);
          if (item.event && item.event.idempotency_key !== `legacy-follow-up:${item.application.id}`) {
            setActivityForm({ app: item.application, kind: "FOLLOW_UP", event: item.event });
          } else setDetail(item.application.id);
        }}
        onCancel={async (item) => {
          try {
            if (item.event) await updateActivity(item.event, { activity_status: "cancelled" });
            else { await updateApplication(item.application, { followUpOn: "", followUpDone: false }); await refresh(); }
            toast.success("Follow-up cancelled");
          } catch (error) {
            if (!isMaintenanceRejection(error)) toast.error("Couldn't cancel this follow-up. Try again.");
          }
        }} />
      <ActivityDialog activity={activityForm} onClose={() => setActivityForm(null)} onSave={saveActivity} />
      <AlertDialog open={!!del} onOpenChange={(o) => !o && setDel(null)}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Delete this application?</AlertDialogTitle><AlertDialogDescription>{del?.title} at {del?.company}, with its notes and history, will be removed from your organizer.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={async () => { if (!del) return; try { await deleteApplication(del.id); setDetail(null); refresh(); toast.success("Application deleted"); } catch (error) { if (!isMaintenanceRejection(error)) toast.error("Couldn't delete. Try again."); } }}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

type Actions = { open: (a: Application) => void; edit: (a: Application) => void; remove: (a: Application) => void; setStatus: (a: Application, s: Stage) => void; scheduleInterview: (a: Application) => void; scheduleFollowUp: (a: Application) => void };

function RowMenu({ a, actions }: { a: Application; actions: Actions }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label="Application actions" onClick={(e) => e.stopPropagation()} className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"><MoreHorizontal className="size-4" /></DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuItem onSelect={() => actions.open(a)}>View details</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => actions.edit(a)}><Pencil className="size-4" /> Edit application</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => actions.scheduleInterview(a)}><CalendarDays className="size-4" /> Schedule interview</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => actions.scheduleFollowUp(a)}><BellRing className="size-4" /> Schedule follow-up</DropdownMenuItem>
        {a.jobUrl && <DropdownMenuItem asChild><a href={a.jobUrl} target="_blank" rel="noreferrer"><ExternalLink className="size-4" /> Open official job</a></DropdownMenuItem>}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => actions.remove(a)} className="text-destructive focus:text-destructive"><Trash2 className="size-4" /> Delete</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ListView({ apps, actions, page, onPageChange }: { apps: Application[]; actions: Actions; page: number; onPageChange: (page: number) => void }) {
  const rows = apps.slice(page * APPLICATIONS_PAGE_SIZE, (page + 1) * APPLICATIONS_PAGE_SIZE);
  return (
    <section className="overflow-hidden rounded-xl border bg-card shadow-soft">
      <table className="hidden w-full table-fixed text-sm lg:table">
        <thead><tr className="border-b bg-surface text-left text-[11px] uppercase tracking-wide text-muted-foreground">
          {[["Company & role", "w-[30%]"], ["Location", "w-[14%]"], ["Status", "w-[12%]"], ["Added", "w-[11%]"], ["Next follow-up", "w-[16%]"], ["Updated", "w-[11%]"], ["", "w-[6%]"]].map(([h, w]) => <th key={h} className={cn("px-4 py-2.5 font-medium", w)}>{h}</th>)}
        </tr></thead>
        <tbody className="divide-y">
          {rows.map((a) => (
            <tr key={a.id} onClick={() => actions.open(a)} className="cursor-pointer transition-colors hover:bg-surface">
              <td className="px-4 py-3"><div className="flex items-center gap-3"><CompanyMark name={a.company} /><div className="min-w-0"><p className="truncate font-medium">{a.title}</p><p className="truncate text-xs text-muted-foreground">{a.company}{a.jobType && ` · ${a.jobType}`}</p></div></div></td>
              <td className="truncate px-4 py-3 text-muted-foreground">{a.location || "—"}</td>
              <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}><StatusSelect a={a} actions={actions} /></td>
              <td className="px-4 py-3 text-muted-foreground">{fmtDate(a.createdAt).replace(/, \d{4}$/, "")}</td>
              <td className="px-4 py-3"><FollowBadge a={a} /></td>
              <td className="px-4 py-3 text-muted-foreground">{fmtDate(a.updatedAt).replace(/, \d{4}$/, "")}</td>
              <td className="px-2 py-3 text-right"><RowMenu a={a} actions={actions} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="divide-y lg:hidden">
        {rows.map((a) => (
          <li key={a.id} onClick={() => actions.open(a)} className="flex cursor-pointer items-start gap-3 p-4 hover:bg-surface">
            <CompanyMark name={a.company} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{a.title}</p>
              <p className="truncate text-xs text-muted-foreground">{a.company}{a.location && ` · ${a.location}`}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs"><StageBadge s={a.status} />{a.followUpOn && <FollowBadge a={a} />}</div>
            </div>
            <RowMenu a={a} actions={actions} />
          </li>
        ))}
      </ul>
      <AdminPagination total={apps.length} page={page} pageSize={APPLICATIONS_PAGE_SIZE} itemLabel="applications" onPageChange={onPageChange} hideNavigationWhenSinglePage />
    </section>
  );
}

function StatusSelect({ a, actions }: { a: Application; actions: Actions }) {
  return (
    <select aria-label="Change status" value={a.status} onChange={(e) => actions.setStatus(a, e.target.value as Stage)} className={cn("cursor-pointer appearance-none rounded-full border px-2.5 py-0.5 text-[11px] font-medium outline-none focus:ring-2 focus:ring-ring/25", STAGE_TONE[a.status])}>
      {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
    </select>
  );
}

function KanbanView({ apps, actions }: { apps: Application[]; actions: Actions }) {
  const [over, setOver] = useState<Stage | null>(null);
  const drop = (s: Stage, id: string) => { const a = apps.find((x) => x.id === id); if (a && a.status !== s) actions.setStatus(a, s); setOver(null); };
  return (
    <div className="-mx-1 overflow-x-auto pb-2">
      <div className="flex gap-3 px-1">
        {STAGES.map((s) => {
          const items = apps.filter((a) => a.status === s);
          return (
            <div key={s} onDragOver={(e) => { e.preventDefault(); setOver(s); }} onDragLeave={() => setOver(null)} onDrop={(e) => drop(s, e.dataTransfer.getData("text/plain"))}
              className={cn("flex max-h-[70vh] w-64 shrink-0 flex-col rounded-xl border bg-surface/70 transition-colors", over === s && "border-primary/40 bg-primary/5")}>
              <div className="sticky top-0 flex items-center justify-between px-3 py-2.5"><StageBadge s={s} /><span className="text-xs tabular-nums text-muted-foreground">{items.length}</span></div>
              <div className="flex-1 space-y-2 overflow-y-auto px-2 pb-2">
                {items.length === 0 ? <p className="rounded-lg border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">Drop an application here</p> : items.map((a) => (
                  <article key={a.id} draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", a.id)} onClick={() => actions.open(a)} className="cursor-grab rounded-lg border bg-card p-3 shadow-soft transition-shadow hover:shadow-float active:cursor-grabbing">
                    <div className="flex items-start gap-2">
                      <CompanyMark name={a.company} />
                      <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{a.title}</p><p className="truncate text-xs text-muted-foreground">{a.company}</p></div>
                      <RowMenu a={a} actions={actions} />
                    </div>
                    <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                      {a.location && <p className="truncate">{a.location}</p>}
                      {a.appliedOn && <p>Applied {fmtDate(a.appliedOn)}</p>}
                      {a.followUpOn && <p className="flex items-center gap-1"><BellRing className="size-3" /> <FollowBadge a={a} /></p>}
                    </div>
                    <div className="mt-2" onClick={(e) => e.stopPropagation()}><StatusSelect a={a} actions={actions} /></div>
                  </article>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ───────── Add / edit ───────── */

export function PendingFollowUpsDrawer({ open, items, onOpenChange, onDone, onEdit, onCancel }: {
  open: boolean; items: PendingFollowUp[]; onOpenChange: (open: boolean) => void;
  onDone: (item: PendingFollowUp) => Promise<void>; onEdit: (item: PendingFollowUp) => void;
  onCancel: (item: PendingFollowUp) => Promise<void>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (item: PendingFollowUp, action: (item: PendingFollowUp) => Promise<void>) => {
    setBusy(item.key);
    try { await action(item); } finally { setBusy(null); }
  };
  const status = {
    overdue: ["Overdue", "border-destructive/30 bg-destructive/10 text-destructive"],
    today: ["Due today", "border-warning/30 bg-warning/10 text-warning"],
    upcoming: ["Upcoming", "border-primary/20 bg-primary/10 text-primary"],
  } as const;
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader className="text-left">
          <SheetTitle>Pending follow-ups</SheetTitle>
          <p className="text-sm text-muted-foreground">Review upcoming and overdue follow-ups for your applications.</p>
        </SheetHeader>
        {items.length === 0 ? (
          <div className="mt-12 rounded-xl border border-dashed p-8 text-center">
            <span className="mx-auto grid size-10 place-items-center rounded-full bg-success/10 text-success"><CheckCircle2 className="size-5" /></span>
            <p className="mt-3 text-sm font-medium">You're all caught up.</p>
          </div>
        ) : (
          <ul className="mt-5 space-y-3">
            {items.map((item) => {
              const [label, tone] = status[item.status];
              const time = item.event?.all_day
                ? item.startsAt.toLocaleDateString(undefined, { dateStyle: "medium" })
                : item.startsAt.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
              return (
                <li key={item.key} className="rounded-xl border bg-card p-4 shadow-soft">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{item.application.company}</p>
                      <p className="mt-0.5 truncate text-sm text-muted-foreground">{item.application.title}</p>
                    </div>
                    <span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium", tone)}>{label}</span>
                  </div>
                  <dl className="mt-3 space-y-1 text-xs">
                    <div className="flex gap-2"><dt className="text-muted-foreground">Purpose</dt><dd>{item.purpose}</dd></div>
                    <div className="flex gap-2"><dt className="text-muted-foreground">Scheduled</dt><dd>{time}</dd></div>
                  </dl>
                  <div className="mt-4 flex flex-wrap gap-2 border-t pt-3">
                    <button type="button" disabled={busy !== null} onClick={() => void run(item, onDone)} className={cn(btn, "text-success")}><Check className="size-3.5" /> Mark done</button>
                    <button type="button" disabled={busy !== null} onClick={() => onEdit(item)} className={btn}><Pencil className="size-3.5" /> Edit</button>
                    <button type="button" disabled={busy !== null} onClick={() => void run(item, onCancel)} className={cn(btn, "text-destructive")}><X className="size-3.5" /> Cancel</button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </SheetContent>
    </Sheet>
  );
}

const emptyInput = (): AppInput => ({ status: "applied", company: "", title: "", location: "", jobType: "", jobUrl: "", careerUrl: "", salary: "", notes: "", appliedOn: "", followUpOn: "", followUpDone: false, followUpNote: "", interviewAt: "", resumeId: "" });

function AppForm({ open, edit, existing, onClose, onSaved }: { open: boolean; edit?: Application | undefined; existing: Application[]; onClose: () => void; onSaved: (value: AppInput) => void }) {
  const { data: resumes } = useQuery({ ...resumesQuery, enabled: open });
  const catalog = useQuery({ ...jobCatalogQuery, enabled: open });
  const jobs = catalog.data?.jobs ?? [];
  const [v, setV] = useState<AppInput>(emptyInput);
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setErr({});
    if (edit) { const { id: _i, fromCatalog: _f, history: _h, createdAt: _c, updatedAt: _u, ...rest } = edit; setV(rest); }
    else setV(emptyInput());
  }, [open, edit]);
  const set = <K extends keyof AppInput>(k: K, val: AppInput[K]) => setV((x) => ({ ...x, [k]: val }));
  const tracked = new Set(existing.map((a) => a.jobId));

  function pickJob(id: string) {
    const j = jobs.find((x) => x.id === id);
    if (!j) return setV((x) => ({ ...x, jobId: "" }));
    setV((x) => ({ ...x, jobId: j.id, company: j.company, title: j.title, location: j.location, jobUrl: j.portal, salary: j.salary, jobType: j.level === "Intern" ? "Internship" : "Full-time" }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const er: Record<string, string> = {};
    if (!v.company.trim()) er["company"] = "Enter the company name";
    if (!v.title.trim()) er["title"] = "Enter the job title";
    for (const k of ["jobUrl", "careerUrl"] as const) if (v[k] && !/^https?:\/\/\S+\.\S+/.test(v[k])) er[k] = "Use a full link starting with https://";
    if (!edit) {
      const dup = existing.find((a) => (v.jobId && a.jobId === v.jobId) || (a.company.toLowerCase() === v.company.trim().toLowerCase() && a.title.toLowerCase() === v.title.trim().toLowerCase()));
      if (dup) er["company"] = "You're already tracking this role — open it from the list instead.";
    }
    setErr(er);
    if (Object.keys(er).length) return;
    setBusy(true);
    try {
      const clean = { ...v, company: v.company.trim(), title: v.title.trim() };
      if (edit) await updateApplication(edit, clean); else await createApplication(clean);
      toast.success(edit ? "Application updated" : "Application added");
      onSaved(v); onClose();
    } catch (x) {
      if (!isMaintenanceRejection(x)) toast.error((x as Error).message || "Couldn't save. Try again.");
    } finally { setBusy(false); }
  }

  const F = ({ k, label, type = "text", ph, opt }: { k: keyof AppInput; label: string; type?: string; ph?: string; opt?: boolean }) => (
    <label className="block text-xs font-medium">
      {label}{opt && <span className="ml-1 font-normal text-muted-foreground">optional</span>}
      <input type={type} value={String(v[k] ?? "")} onChange={(e) => set(k, e.target.value as never)} placeholder={ph} className={cn(input, "mt-1.5", err[k] && "border-destructive")} />
      {err[k] && <span className="mt-1 block font-normal text-destructive">{err[k]}</span>}
    </label>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader><DialogTitle>{edit ? "Edit application" : "Add application"}</DialogTitle><DialogDescription>Record a role from CareerOS or one you found elsewhere.</DialogDescription></DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {!edit && (
            <label className="block text-xs font-medium">From CareerOS Opportunities <span className="font-normal text-muted-foreground">optional</span>
              <select value={v.jobId ?? ""} onChange={(e) => pickJob(e.target.value)} className={cn(input, "mt-1.5")}>
                <option value="">— A job I found outside CareerOS —</option>
                {jobs.map((j) => <option key={j.id} value={j.id} disabled={tracked.has(j.id)}>{j.company} — {j.title}{tracked.has(j.id) ? " (already tracked)" : ""}</option>)}
              </select>
            </label>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {F({ k: "company", label: "Company name", ph: "Company" })}
            {F({ k: "title", label: "Job title", ph: "Software Engineer" })}
            <label className="block text-xs font-medium">Application status
              <select value={v.status} onChange={(e) => set("status", e.target.value as Stage)} className={cn(input, "mt-1.5")}>{STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}</select>
            </label>
            <label className="block text-xs font-medium">Job type <span className="font-normal text-muted-foreground">optional</span>
              <select value={v.jobType} onChange={(e) => set("jobType", e.target.value)} className={cn(input, "mt-1.5")}><option value="">—</option>{JOB_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
            </label>
            {F({ k: "location", label: "Location", ph: "Bengaluru / Remote", opt: true })}
            {F({ k: "salary", label: "Salary range", ph: "₹8–12 LPA", opt: true })}
            {F({ k: "jobUrl", label: "Official job URL", ph: "https://…", opt: true })}
            {F({ k: "careerUrl", label: "Company career page", ph: "https://…", opt: true })}
            {F({ k: "appliedOn", label: "Application date", type: "date", opt: true })}
            {F({ k: "interviewAt", label: "Interview date", type: "datetime-local", opt: true })}
            {F({ k: "followUpOn", label: "Follow-up date", type: "date", opt: true })}
            {F({ k: "followUpNote", label: "Follow-up reminder", ph: "e.g. Check status with recruiter", opt: true })}
            <label className="block text-xs font-medium sm:col-span-2">Resume used <span className="font-normal text-muted-foreground">optional</span>
              <select value={v.resumeId} onChange={(e) => set("resumeId", e.target.value)} className={cn(input, "mt-1.5")}><option value="">—</option>{(resumes ?? []).map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}</select>
            </label>
            <label className="block text-xs font-medium sm:col-span-2">Notes <span className="font-normal text-muted-foreground">optional</span>
              <textarea rows={3} value={v.notes} onChange={(e) => set("notes", e.target.value)} className={cn(input, "mt-1.5")} placeholder="Referral, recruiter name, what to prepare…" />
            </label>
          </div>
          <div className="flex justify-end gap-2 border-t pt-4"><button type="button" onClick={onClose} className={btn}>Cancel</button><button className={btnPrimary} disabled={busy}>{busy ? "Saving…" : "Save Application"}</button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ActivityDialog({ activity, onClose, onSave }: {
  activity: { app: Application; kind: "INTERVIEW" | "FOLLOW_UP"; event?: CalendarEventRecord } | null;
  onClose: () => void;
  onSave: (event: CalendarEventInput, existing?: CalendarEventRecord) => Promise<void>;
}) {
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("09:00");
  const [mode, setMode] = useState<"virtual" | "in_person" | "phone">("virtual");
  const [link, setLink] = useState("");
  const [location, setLocation] = useState("");
  const [purpose, setPurpose] = useState<NonNullable<CalendarEventInput["follow_up_purpose"]>>("application_status_inquiry");
  const [notes, setNotes] = useState("");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!activity) return;
    const e = activity.event;
    const start = e ? new Date(e.starts_at) : new Date(Date.now() + 86400000);
    setDate(start.getFullYear() + "-" + String(start.getMonth() + 1).padStart(2, "0") + "-" + String(start.getDate()).padStart(2, "0"));
    setTime(e ? String(start.getHours()).padStart(2, "0") + ":" + String(start.getMinutes()).padStart(2, "0") : activity.kind === "INTERVIEW" ? "10:00" : "09:00");
    setTitle(e?.title ?? (activity.kind === "INTERVIEW" ? "Interview: " : "Follow-up: ") + activity.app.company + " — " + activity.app.title);
    setMode(e?.interview_mode ?? "virtual");
    setLink(e?.meeting_url ?? "");
    setLocation(e?.location ?? "");
    setPurpose(e?.follow_up_purpose ?? "application_status_inquiry");
    setNotes(e?.notes ?? "");
    setKey(e?.idempotency_key ?? "application-" + activity.kind.toLowerCase() + ":" + activity.app.id + ":" + crypto.randomUUID());
  }, [activity]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activity || !date || !time) return;
    setBusy(true);
    try {
      const starts_at = new Date(date + "T" + time).toISOString();
      const value: CalendarEventInput = {
        type: activity.kind === "INTERVIEW" ? "INTERVIEW" : "REMINDER",
        title, notes: notes || null, location: location || null, all_day: false,
        starts_at, ends_at: activity.kind === "INTERVIEW" ? new Date(new Date(starts_at).getTime() + 3600000).toISOString() : null,
        application_id: activity.app.id, activity_kind: activity.kind, activity_status: activity.event?.activity_status ?? "scheduled",
        interview_mode: activity.kind === "INTERVIEW" ? mode : null, meeting_url: activity.kind === "INTERVIEW" ? link || null : null,
        follow_up_purpose: activity.kind === "FOLLOW_UP" ? purpose : null, idempotency_key: activity.event?.idempotency_key ?? key,
      };
      await onSave(value, activity.event);
      toast.success(activity.kind === "INTERVIEW" ? "Interview added to Calendar" : "Follow-up added to Calendar");
      onClose();
    } catch (error) {
      if (!isMaintenanceRejection(error)) toast.error("Couldn't save this Calendar activity. Try again.");
    } finally { setBusy(false); }
  };
  const isInterview = activity?.kind === "INTERVIEW";
  return (
    <Dialog open={!!activity} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>{activity?.event ? "Edit" : "Schedule"} {isInterview ? "interview" : "follow-up"}</DialogTitle><DialogDescription>{activity?.app.company} · {activity?.app.title}. This activity will also appear in Calendar.</DialogDescription></DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <label className="block text-xs font-medium">{isInterview ? "Interview round or title" : "Follow-up title"}<input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className={cn(input, "mt-1.5")} /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-medium">Date<input required type="date" value={date} onChange={(e) => setDate(e.target.value)} className={cn(input, "mt-1.5")} /></label>
            <label className="block text-xs font-medium">Time<input required type="time" value={time} onChange={(e) => setTime(e.target.value)} className={cn(input, "mt-1.5")} /></label>
          </div>
          {isInterview ? <>
            <label className="block text-xs font-medium">Interview mode<select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} className={cn(input, "mt-1.5")}><option value="virtual">Virtual</option><option value="in_person">In-person</option><option value="phone">Phone</option></select></label>
            <label className="block text-xs font-medium">Meeting link<input type="url" value={link} onChange={(e) => setLink(e.target.value)} className={cn(input, "mt-1.5")} placeholder="https://…" /></label>
            <label className="block text-xs font-medium">Location<input value={location} onChange={(e) => setLocation(e.target.value)} className={cn(input, "mt-1.5")} /></label>
          </> : <label className="block text-xs font-medium">Follow-up purpose<select value={purpose ?? "other"} onChange={(e) => setPurpose(e.target.value as NonNullable<typeof purpose>)} className={cn(input, "mt-1.5")}><option value="application_status_inquiry">Application status inquiry</option><option value="interview_follow_up">Interview follow-up</option><option value="recruiter_communication">Recruiter communication</option><option value="offer_follow_up">Offer follow-up</option><option value="other">Other</option></select></label>}
          <label className="block text-xs font-medium">Notes <span className="font-normal text-muted-foreground">optional</span><textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} className={cn(input, "mt-1.5")} /></label>
          <p className="text-xs text-muted-foreground">Calendar reminders are recorded here. Automatic email or push delivery is not available.</p>
          <div className="flex justify-end gap-2 border-t pt-3"><button type="button" className={btn} onClick={onClose}>{activity?.event ? "Close" : "Skip for now"}</button><button className={btnPrimary} disabled={busy}>{busy ? "Saving…" : activity?.event ? "Save changes" : isInterview ? "Schedule interview" : "Schedule follow-up"}</button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ───────── Details drawer ───────── */

function DetailSheet({ a, onClose, actions, update, activities, onEditActivity, onUpdateActivity }: {
  a: Application | null; onClose: () => void; actions: Actions; update: (a: Application, patch: Partial<AppInput>) => void;
  activities: CalendarEventRecord[]; onEditActivity: (event: CalendarEventRecord) => void;
  onUpdateActivity: (event: CalendarEventRecord, patch: Partial<CalendarEventInput>) => void;
}) {
  const { data: resumes } = useQuery({ ...resumesQuery, enabled: !!a });
  const [fu, setFu] = useState("");
  useEffect(() => setFu(a?.followUpOn ?? ""), [a?.id, a?.followUpOn]);
  const resume = resumes?.find((r) => r.id === a?.resumeId);
  const Row = ({ k, children }: { k: string; children: React.ReactNode }) => <div className="flex justify-between gap-4 py-1.5 text-sm"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 truncate text-right">{children || <span className="text-muted-foreground">Not added</span>}</dd></div>;
  const H = ({ children }: { children: React.ReactNode }) => <h3 className="mb-1 mt-6 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{children}</h3>;

  return (
    <Sheet open={!!a} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        {a && (
          <>
            <SheetHeader className="text-left">
              <div className="flex items-center gap-3"><CompanyMark name={a.company} /><div className="min-w-0"><SheetTitle className="truncate">{a.title}</SheetTitle><p className="text-sm text-muted-foreground">{a.company}</p></div></div>
            </SheetHeader>
            <div className="mt-4 flex flex-wrap gap-2">
              <button className={btn} onClick={() => actions.edit(a)}><Pencil className="size-4" /> Edit</button>
              {a.jobUrl && <a href={a.jobUrl} target="_blank" rel="noreferrer" className={btnPrimary}><ExternalLink className="size-4" /> Open official job</a>}
              <button className={cn(btn, "text-destructive")} onClick={() => actions.remove(a)}><Trash2 className="size-4" /></button>
            </div>

            <H>Application status</H>
            <div className="flex items-center justify-between py-1.5"><StatusSelect a={a} actions={actions} /><span className="text-xs text-muted-foreground">Updated {fmtDate(a.updatedAt)}</span></div>
            <p className="text-[11px] text-muted-foreground">Status reflects your own updates, not the employer's system.</p>

            <H>Job information</H>
            <dl className="divide-y">
              <Row k="Location">{a.location}</Row>
              <Row k="Job type">{a.jobType}</Row>
              <Row k="Salary">{a.salary}</Row>
              <Row k="Official job">{a.jobUrl && <a href={a.jobUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">{a.jobUrl.replace(/^https?:\/\//, "")}</a>}</Row>
              <Row k="Career page">{a.careerUrl && <a href={a.careerUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">{a.careerUrl.replace(/^https?:\/\//, "")}</a>}</Row>
              <Row k="Date added">{fmtDate(a.createdAt)}</Row>
              <Row k="Applied on">{fmtDate(a.appliedOn)}</Row>
              {a.fromCatalog && <Row k="Listing"><Link to="/jobs/$jobId" params={{ jobId: a.jobId }} className="text-primary hover:underline">View in Opportunities</Link></Row>}
            </dl>

            <H>Follow-up</H>
            <button className={btn} onClick={() => actions.scheduleFollowUp(a)}><BellRing className="size-4" /> Schedule follow-up</button>
            {activities.filter((e) => e.activity_kind === "FOLLOW_UP").map((event) => (
              <div key={event.id} className="mt-2 rounded-lg border p-3">
                <div className="flex items-start justify-between gap-3">
                  <div><p className="text-sm font-medium">{event.title}</p><p className="text-xs text-muted-foreground">{new Date(event.starts_at).toLocaleString()} · {event.activity_status}</p>{event.notes && <p className="mt-1 text-sm text-muted-foreground">{event.notes}</p>}</div>
                  {event.activity_status === "scheduled" && <div className="flex gap-2"><button className="text-xs text-primary hover:underline" onClick={() => onEditActivity(event)}>Edit</button><button className="text-xs text-success hover:underline" onClick={() => onUpdateActivity(event, { activity_status: "completed" })}>Complete</button><button className="text-xs text-destructive hover:underline" onClick={() => onUpdateActivity(event, { activity_status: "cancelled" })}>Cancel</button></div>}
                </div>
              </div>
            ))}
            <div className="flex items-center gap-2">
              <input type="date" value={fu} onChange={(e) => setFu(e.target.value)} className={cn(input, "flex-1")} aria-label="Follow-up date" />
              <button className={btn} disabled={fu === a.followUpOn} onClick={() => update(a, { followUpOn: fu, followUpDone: false })}>Set</button>
            </div>
            {a.followUpOn && (
              <div className="mt-2 flex items-center justify-between text-sm"><FollowBadge a={a} />
                {!a.followUpDone && <button className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline" onClick={() => update(a, { followUpDone: true })}><CheckCircle2 className="size-3.5" /> Mark done</button>}
              </div>
            )}
            {a.followUpNote && <p className="mt-1 text-sm text-muted-foreground">{a.followUpNote}</p>}
            <p className="mt-1 text-[11px] text-muted-foreground">Reminders show on this page; email reminders aren't available yet.</p>
            {a.notes && <p className="mt-3 whitespace-pre-wrap rounded-lg bg-surface p-3 text-sm">{a.notes}</p>}

            <H>Resume</H>
            <div className="flex items-center justify-between text-sm">
              {resume ? <Link to="/resumes" search={{ id: resume.id }} className="inline-flex items-center gap-1.5 text-primary hover:underline"><FileText className="size-4" /> {resume.title}</Link> : <span className="text-muted-foreground">No resume linked</span>}
              <Link to="/resumes" search={{}} className="text-xs font-medium text-primary hover:underline">Resume Builder</Link>
            </div>

            <H>Interview preparation</H>
            <button className={btn} onClick={() => actions.scheduleInterview(a)}><CalendarDays className="size-4" /> Schedule interview</button>
            {activities.filter((e) => e.activity_kind === "INTERVIEW").map((event) => (
              <div key={event.id} className="mt-2 rounded-lg border p-3 text-sm">
                <div className="flex items-start justify-between gap-3"><div><p className="font-medium">{event.title}</p><p className="text-xs text-muted-foreground">{new Date(event.starts_at).toLocaleString()} · {event.interview_mode ?? ""}</p>{event.meeting_url && <a className="text-xs text-primary hover:underline" href={event.meeting_url} target="_blank" rel="noreferrer">Meeting link</a>}</div>{event.activity_status === "scheduled" && <button className="text-xs text-primary hover:underline" onClick={() => onEditActivity(event)}>Edit</button>}</div>
              </div>
            ))}
            <Row k="Interview date">{a.interviewAt && new Date(a.interviewAt).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })}</Row>
            <div className="mt-2 flex gap-2"><Link to="/interviews" className={btn}><MessagesSquare className="size-4" /> Interview prep</Link><Link to="/calendar" className={btn}><CalendarDays className="size-4" /> Calendar</Link></div>

            <H>Timeline</H>
            {a.history.length === 0 ? (
              <p className="text-sm text-muted-foreground">Currently <b>{STAGE_LABEL[a.status]}</b>. Changes from now on will appear here.</p>
            ) : (
              <ol className="relative ml-2 space-y-3 border-l pl-4">
                {[...a.history].reverse().map((h, i) => (
                  <li key={i} className="text-sm">
                    <span className="absolute -left-[5px] mt-1.5 size-2.5 rounded-full border-2 border-card bg-primary" />
                    <p>{h.text}</p>
                    <p className="text-xs text-muted-foreground">{fmtDate(h.at)} · {h.by === "you" ? "Recorded by you" : "System"}</p>
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
