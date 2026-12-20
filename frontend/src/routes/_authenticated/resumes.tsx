import { createFileRoute, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { toast } from "sonner";
import { isMaintenanceRejection } from "@/services/api";
import { USE_API } from "@/services/backend";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleDashed,
  Copy,
  Download,
  Eye,
  FileDown,
  FileText,
  Grid2X2,
  List,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Save,
  Sparkles,
  Target,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { PageHeader } from "@/components/app-shell";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Editor, SectionOrder, STEP_SECTIONS } from "@/components/resume/editor";
import { ResumePreview } from "@/components/resume/preview";
import { ResumeDocument, RESUME_CSS } from "@/components/resume/resume-document";
import { ResumeThumbnail } from "@/components/resume/thumbnail";
import { inputCls } from "@/components/resume/fields";
import { jobCatalogQuery } from "@/lib/job-catalog";
import { profileQuery, savedJobsQuery } from "@/lib/user-data";
import {
  atsReadiness,
  emptyResume,
  jobAlignment,
  normalize,
  qualityChecks,
  sectionDone,
  TEMPLATES,
  type ResumeData,
  type TemplateId,
} from "@/lib/resume/model";
import {
  createResume,
  deleteResume,
  parseResumeImport,
  resumesQuery,
  saveResume,
  saveResumeImport,
  type ResumeRecord,
  type ResumeImportDraft,
} from "@/lib/resume/service";
import { exportDocx, exportPdf } from "@/lib/resume/export";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

export const Route = createFileRoute("/_authenticated/resumes")({
  validateSearch: z.object({ id: z.string().optional() }),
  head: () => ({
    meta: [
      { title: "Resume builder — CareerOS" },
      {
        name: "description",
        content: "Build a professional resume, tailor it to a role and export it as PDF or Word.",
      },
      { property: "og:title", content: "Resume builder — CareerOS" },
      {
        property: "og:description",
        content: "Build a professional resume, tailor it to a role and export it as PDF or Word.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ResumesPage,
});

const STEPS = [
  "Personal details",
  "Experience & projects",
  "Skills & education",
  "Design & preview",
  "Download",
];
const btn =
  "inline-flex items-center gap-1.5 rounded-lg border bg-card px-3 py-2 text-sm font-medium transition-colors hover:bg-muted disabled:opacity-50";
const btnPrimary =
  "inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50";
const duplicateResumeNameMessage =
  "A resume with this name already exists. Please choose a different name.";
const EMPTY_RESUMES: ResumeRecord[] = [];

function sameResumeFamily(resume: ResumeRecord, current: ResumeRecord | null) {
  const source = (item: ResumeRecord | null) => item?.data?.studio?.sourceResumeId ?? item?.id;
  return current !== null && source(resume) === source(current);
}

function nextAvailableResumeTitle(
  title: string,
  resumes: ResumeRecord[],
  current: ResumeRecord | null = null,
) {
  const base = title.trim().replace(/\s+/g, " ");
  const occupied = (candidate: string) =>
    resumes.some(
      (resume) =>
        resume.title.trim().toLocaleLowerCase() === candidate.toLocaleLowerCase() &&
        !sameResumeFamily(resume, current),
    );
  let suffix = 2;
  while (occupied(`${base} (${suffix})`)) suffix++;
  return `${base} (${suffix})`;
}

function ResumesPage() {
  const { id } = Route.useSearch();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  if (pathname.startsWith("/resumes/optimizer/")) return <Outlet />;
  return id ? <Workspace key={id} id={id} /> : <ResumeList />;
}

/* ───────────────────────── My resumes ───────────────────────── */

function ResumeList() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: profile } = useQuery(profileQuery);
  const list = useQuery(resumesQuery);
  const catalog = useQuery(jobCatalogQuery);
  const jobs = catalog.data?.jobs ?? [];
  const resumes = list.data ?? EMPTY_RESUMES;
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [versionFilter, setVersionFilter] = useState("all");
  const [sort, setSort] = useState("updated-desc");
  const [view, setView] = useState<"grid" | "list">(() => {
    try {
      return localStorage.getItem("careeros-resume-view") === "list" ? "list" : "grid";
    } catch {
      return "grid";
    }
  });
  const [renaming, setRenaming] = useState<ResumeRecord | null>(null);
  const [deleting, setDeleting] = useState<ResumeRecord | null>(null);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importDraft, setImportDraft] = useState<ResumeImportDraft | null>(null);
  const [importData, setImportData] = useState<ResumeData | null>(null);
  const [importRole, setImportRole] = useState(profile?.target_role ?? "");
  const [importRequestId, setImportRequestId] = useState("");
  const [importError, setImportError] = useState("");
  const [importStep, setImportStep] = useState(0);
  const [draggingFile, setDraggingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [newTitle, setNewTitle] = useState("");
  const [newTitleError, setNewTitleError] = useState("");
  const [newRole, setNewRole] = useState(profile?.target_role ?? "");
  const [customName, setCustomName] = useState(false);
  const normalizedNewTitle = newTitle.trim().toLocaleLowerCase();
  const duplicateNewTitle = Boolean(
    customName &&
    normalizedNewTitle &&
    (newTitleError === duplicateResumeNameMessage ||
      resumes.some(
        (resume) =>
          resume.title.trim().toLocaleLowerCase() === normalizedNewTitle &&
          !sameResumeFamily(resume, null),
      )),
  );
  const suggestedNewTitle = duplicateNewTitle ? nextAvailableResumeTitle(newTitle, resumes) : "";
  const open = (id: string) => navigate({ to: "/resumes", search: { id } });
  const openOptimizer = (id: string) =>
    navigate({ to: "/resumes/optimizer/$resumeId", params: { resumeId: id } });
  const roles = [
    ...new Set(
      resumes
        .map((resume) => resume.target_role?.trim())
        .filter((role): role is string => Boolean(role)),
    ),
  ].sort((a, b) => a.localeCompare(b));
  const filteredResumes = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return resumes
      .filter((resume) => {
        const targetRole = resume.target_role?.trim() || "General resume";
        const isOptimized = Boolean(resume.data?.studio?.version);
        return (
          (!query ||
            resume.title.toLocaleLowerCase().includes(query) ||
            targetRole.toLocaleLowerCase().includes(query)) &&
          (roleFilter === "all" || targetRole === roleFilter) &&
          (versionFilter === "all" || (versionFilter === "optimized") === isOptimized)
        );
      })
      .sort((a, b) => {
        if (sort === "updated-asc") return a.updated_at.localeCompare(b.updated_at);
        if (sort === "name-asc")
          return a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
        if (sort === "name-desc")
          return b.title.localeCompare(a.title, undefined, { sensitivity: "base" });
        return b.updated_at.localeCompare(a.updated_at);
      });
  }, [resumes, search, roleFilter, versionFilter, sort]);
  const changeView = (next: "grid" | "list") => {
    setView(next);
    try {
      localStorage.setItem("careeros-resume-view", next);
    } catch {
      /* Storage may be unavailable. */
    }
  };

  const create = useMutation({
    mutationFn: (r: Parameters<typeof createResume>[0]) => createResume(r),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["resumes"] });
      setCreateDialogOpen(false);
      open(r.id);
    },
    onError: (error) => {
      if (error instanceof Error && error.message === duplicateResumeNameMessage) {
        setNewTitleError(error.message);
      } else if (!isMaintenanceRejection(error)) {
        toast.error("Couldn't create the resume. Try again.");
      }
    },
  });
  const parseImport = useMutation({
    mutationFn: (file: File) => parseResumeImport(file),
    onSuccess: (draft) => {
      setImportDraft(draft);
      setImportData({ ...draft.data, imported_unmapped: draft.unmapped_content });
      setImportRequestId(crypto.randomUUID());
      setImportStep(0);
      setImportError("");
    },
    onError: (error) => setImportError(error instanceof Error ? error.message : "We couldn't read this file. Try another PDF or DOCX."),
  });
  const saveImport = useMutation({
    mutationFn: () => {
      if (!importData || !importRequestId) throw new Error("Review the imported resume before saving.");
      return saveResumeImport({ id: importRequestId, target_role: importRole.trim() || null, data: importData });
    },
    onSuccess: (record) => {
      void qc.invalidateQueries({ queryKey: ["resumes"] });
      setImportDialogOpen(false);
      setImportFile(null);
      setImportDraft(null);
      setImportData(null);
      setImportError("");
      setImportRequestId("");
      toast.success("Resume imported successfully.");
      open(record.id);
    },
    onError: (error) => {
      if (!isMaintenanceRejection(error)) setImportError(error instanceof Error ? error.message : "Couldn't save the imported resume. Try again.");
    },
  });
  const closeImport = (nextOpen: boolean) => {
    if (!nextOpen && (parseImport.isPending || saveImport.isPending)) return;
    setImportDialogOpen(nextOpen);
    if (!nextOpen) {
      setImportFile(null);
      setImportDraft(null);
      setImportData(null);
      setImportError("");
      setImportRequestId("");
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };
  const chooseImportFile = (file?: File) => {
    setImportError("");
    if (!file) return;
    if (!/\.(pdf|docx)$/i.test(file.name)) {
      setImportFile(null);
      setImportError("Choose a PDF or DOCX file.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setImportFile(null);
      setImportError("The file is larger than the 5 MB limit.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    setImportFile(file);
    setImportDraft(null);
    setImportData(null);
    setImportRequestId("");
  };
  const formatFileSize = (size: number) => size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / (1024 * 1024)).toFixed(1)} MB`;
  const newResume = () => {
    const role = profile?.target_role ?? "";
    setNewRole(role);
    setNewTitle(role ? `${role} Resume` : "My Resume");
    setNewTitleError("");
    setCustomName(false);
    setCreateDialogOpen(true);
  };
  const confirmCreateResume = () => {
    const role = newRole.trim();
    if (!newTitle.trim() || newTitle.trim().length > 200 || duplicateNewTitle) return;
    create.mutate({
      title: newTitle,
      auto_name: !customName,
      target_role: role || null,
      template: "ats",
      data: emptyResume({ name: profile?.full_name ?? null, email: profile?.email ?? null, role }),
    });
  };
  return (
    <>
      <PageHeader
        eyebrow="Resume workspace"
        title="My Resumes"
        sub="Your role-specific documents, versions and recent work."
        right={
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => { setImportRole(profile?.target_role ?? ""); setImportDialogOpen(true); }} disabled={create.isPending} className={btn}>
              <Upload className="size-4" /> Import Resume
            </button>
            <button onClick={newResume} disabled={create.isPending} className={btnPrimary}>
              {create.isPending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} New resume
            </button>
          </div>
        }
      />

      <Dialog open={importDialogOpen} onOpenChange={closeImport}>
        <DialogContent className={importDraft ? "h-[90vh] max-w-5xl overflow-y-auto" : "max-w-lg"}>
          <DialogHeader>
            <DialogTitle>{importDraft ? "Review imported resume" : "Import your resume"}</DialogTitle>
            {!importDraft && <p className="text-sm text-muted-foreground">Upload an existing resume to create an editable CareerOS resume.</p>}
          </DialogHeader>
          {!USE_API ? (
            <div role="alert" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-foreground">
              Resume import requires the CareerOS API service, which is not configured for this workspace.
            </div>
          ) : !importDraft ? (
            <div className="space-y-4">
              <input ref={fileInputRef} type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="sr-only" onChange={(event) => chooseImportFile(event.target.files?.[0])} aria-label="Choose a PDF or DOCX resume" />
              <div
                role="button"
                tabIndex={0}
                aria-label="Choose or drop a PDF or DOCX resume"
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); fileInputRef.current?.click(); } }}
                onDragOver={(event) => { event.preventDefault(); setDraggingFile(true); }}
                onDragLeave={() => setDraggingFile(false)}
                onDrop={(event) => { event.preventDefault(); setDraggingFile(false); chooseImportFile(event.dataTransfer.files[0]); }}
                className={cn("flex min-h-36 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-5 text-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", draggingFile ? "border-primary bg-primary/5" : "border-border hover:border-primary/50 hover:bg-muted/40")}
              >
                <Upload className="mb-2 size-6 text-primary" />
                <span className="text-sm font-medium">Drop your resume here or <span className="text-primary underline">browse files</span></span>
                <span className="mt-1 text-xs text-muted-foreground">PDF or DOCX · up to 5 MB</span>
              </div>
              {importFile && <div className="flex items-center gap-3 rounded-lg border bg-muted/30 px-3 py-2.5"><FileText className="size-4 shrink-0 text-primary" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{importFile.name}</p><p className="text-xs text-muted-foreground">{formatFileSize(importFile.size)}</p></div><button type="button" className={cn(btn, "p-1.5")} onClick={() => { setImportFile(null); setImportError(""); if (fileInputRef.current) fileInputRef.current.value = ""; }} aria-label="Remove selected file"><X className="size-4" /></button><button type="button" className="text-xs font-medium text-primary underline" onClick={() => fileInputRef.current?.click()}>Replace</button></div>}
              {importError && <p role="alert" className="text-sm text-destructive">{importError}</p>}
              <div className="flex justify-end gap-2"><button type="button" className={btn} onClick={() => closeImport(false)} disabled={parseImport.isPending}>Cancel</button><button type="button" className={btnPrimary} onClick={() => importFile && parseImport.mutate(importFile)} disabled={!importFile || parseImport.isPending}>{parseImport.isPending ? <><Loader2 className="size-4 animate-spin" /> Processing resume…</> : "Import Resume"}</button></div>
            </div>
          ) : importData ? (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">Review the extracted information and correct anything that needs attention. Nothing is saved until you confirm.</p>
              {importDraft.warnings.length > 0 && <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm"><p className="mb-1 font-medium">Please review these fields</p><ul className="list-inside list-disc space-y-1">{importDraft.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></div>}
              <label className="block text-xs font-medium">Target role<select value={importRole} onChange={(event) => setImportRole(event.target.value)} className={cn(inputCls, "mt-1.5")}><option value="">General resume</option>{[...new Set([profile?.target_role, ...jobs.map((job) => job.title)].filter((role): role is string => Boolean(role)))].map((role) => <option key={role} value={role}>{role}</option>)}</select></label>
              <div className="flex flex-wrap gap-2 border-b pb-3">{["Personal details", "Experience & projects", "Skills & education"].map((label, index) => <button key={label} type="button" aria-pressed={importStep === index} className={cn("rounded-full px-3 py-1.5 text-xs font-medium", importStep === index ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground")} onClick={() => setImportStep(index)}>{label}</button>)}</div>
              <Editor key={importStep} data={importData} set={(update) => setImportData((current) => current ? update(current) : current)} step={importStep} role={importRole} />
              {importError && <p role="alert" className="text-sm text-destructive">{importError}</p>}
              <div className="sticky bottom-0 flex justify-end gap-2 border-t bg-background py-3"><button type="button" className={btn} onClick={() => closeImport(false)} disabled={saveImport.isPending}>Cancel</button><button type="button" className={btnPrimary} onClick={() => saveImport.mutate()} disabled={saveImport.isPending}>{saveImport.isPending ? <><Loader2 className="size-4 animate-spin" /> Saving…</> : "Save and open resume"}</button></div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>New resume</DialogTitle>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              confirmCreateResume();
            }}
          >
            <div>
              <label className="block text-xs font-medium">
                Resume name
                <input
                  required
                  maxLength={200}
                  value={newTitle}
                  aria-invalid={duplicateNewTitle}
                  onChange={(event) => {
                    setNewTitle(event.target.value);
                    setNewTitleError("");
                    setCustomName(true);
                  }}
                  className={cn(inputCls, "mt-1.5")}
                  autoFocus
                />
              </label>
              {(duplicateNewTitle || newTitleError) && (
                <p role="alert" className="mt-1.5 text-xs text-destructive">
                  {duplicateResumeNameMessage}{" "}
                  {suggestedNewTitle && (
                    <button
                      type="button"
                      className="font-medium underline"
                      onClick={() => {
                        setNewTitle(suggestedNewTitle);
                        setNewTitleError("");
                        setCustomName(true);
                      }}
                    >
                      {suggestedNewTitle}
                    </button>
                  )}
                </p>
              )}
            </div>
            <label className="block text-xs font-medium">
              Target role
              <select
                value={newRole}
                onChange={(event) => {
                  setNewRole(event.target.value);
                  if (!customName)
                    setNewTitle(event.target.value ? `${event.target.value} Resume` : "My Resume");
                }}
                className={cn(inputCls, "mt-1.5")}
              >
                <option value="">General resume</option>
                {[
                  ...new Set(
                    [profile?.target_role, ...jobs.map((job) => job.title)].filter(
                      (role): role is string => Boolean(role),
                    ),
                  ),
                ].map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" className={btn} onClick={() => setCreateDialogOpen(false)}>
                Cancel
              </button>
              <button
                type="submit"
                className={btnPrimary}
                disabled={
                  create.isPending ||
                  !newTitle.trim() ||
                  newTitle.trim().length > 200 ||
                  duplicateNewTitle
                }
              >
                {create.isPending ? "Creating…" : "Create resume"}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <section
        id="my-resumes"
        aria-labelledby="my-resumes-heading"
        className="@container/resumes scroll-mt-24"
      >
        <style>{RESUME_CSS}</style>
        <div className="mb-4 flex items-end justify-between gap-3">
          <h2 id="my-resumes-heading" className="sr-only">
            My Resumes
          </h2>
          {resumes.length > 0 && (
            <span className="text-xs text-muted-foreground">{resumes.length} saved</span>
          )}
        </div>
        {list.isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-72 rounded-xl" />
            ))}
          </div>
        ) : list.isError ? (
          <div className="flex items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-sm">
            <AlertCircle className="size-4 text-destructive" /> Couldn't load your resumes.{" "}
            <button className="font-medium underline" onClick={() => list.refetch()}>
              Retry
            </button>
          </div>
        ) : !list.data?.length ? (
          <div className="rounded-xl border border-dashed bg-card px-6 py-10 text-center">
            <span className="mx-auto grid size-11 place-items-center rounded-full bg-accent text-accent-foreground">
              <FileText className="size-5" />
            </span>
            <p className="mt-4 font-semibold">Your studio is ready</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
              Create your first resume from your CareerOS profile, then analyze and tailor it for
              the roles you want.
            </p>
            <button
              onClick={newResume}
              disabled={create.isPending}
              className={cn(btnPrimary, "mt-5")}
            >
              <Plus className="size-4" /> Create your first resume
            </button>
          </div>
        ) : (
          <TooltipProvider delayDuration={400}>
            <div className="mb-4 grid gap-2 rounded-xl border bg-card p-3 sm:grid-cols-2 xl:grid-cols-[minmax(180px,1fr)_repeat(3,minmax(145px,190px))_auto]">
              <label className="relative min-w-0">
                <span className="sr-only">Search resumes</span>
                <FileText
                  aria-hidden="true"
                  className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search names or roles"
                  className={cn(inputCls, "pl-9")}
                />
              </label>
              <label>
                <span className="sr-only">Filter by target role</span>
                <select
                  aria-label="Filter by target role"
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  className={inputCls}
                >
                  <option value="all">All roles</option>
                  {roles.map((role) => (
                    <option key={role} value={role}>
                      {role}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="sr-only">Filter by version</span>
                <select
                  aria-label="Filter by version"
                  value={versionFilter}
                  onChange={(e) => setVersionFilter(e.target.value)}
                  className={inputCls}
                >
                  <option value="all">All versions</option>
                  <option value="original">Original</option>
                  <option value="optimized">Optimized</option>
                </select>
              </label>
              <label>
                <span className="sr-only">Sort resumes</span>
                <select
                  aria-label="Sort resumes"
                  value={sort}
                  onChange={(e) => setSort(e.target.value)}
                  className={inputCls}
                >
                  <option value="updated-desc">Updated · newest</option>
                  <option value="updated-asc">Updated · oldest</option>
                  <option value="name-asc">Name · A to Z</option>
                  <option value="name-desc">Name · Z to A</option>
                </select>
              </label>
              <div
                role="group"
                aria-label="Resume display"
                className="flex items-center gap-1 sm:col-span-2 xl:col-span-1"
              >
                <button
                  type="button"
                  aria-label="Grid view"
                  aria-pressed={view === "grid"}
                  onClick={() => changeView("grid")}
                  className={cn(
                    btn,
                    "min-h-10 flex-1 justify-center",
                    view === "grid" && "border-primary bg-primary/5 text-primary",
                  )}
                >
                  <Grid2X2 className="size-4" />
                  <span className="xl:sr-only">Grid</span>
                </button>
                <button
                  type="button"
                  aria-label="List view"
                  aria-pressed={view === "list"}
                  onClick={() => changeView("list")}
                  className={cn(
                    btn,
                    "min-h-10 flex-1 justify-center",
                    view === "list" && "border-primary bg-primary/5 text-primary",
                  )}
                >
                  <List className="size-4" />
                  <span className="xl:sr-only">List</span>
                </button>
              </div>
            </div>
            {filteredResumes.length === 0 ? (
              <div className="rounded-xl border border-dashed bg-card px-6 py-10 text-center">
                <p className="font-semibold">No resumes match these filters</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Try another name or clear a filter.
                </p>
                <button
                  className={cn(btn, "mt-3")}
                  onClick={() => {
                    setSearch("");
                    setRoleFilter("all");
                    setVersionFilter("all");
                  }}
                >
                  Clear filters
                </button>
              </div>
            ) : (
              <div
                className={
                  view === "grid"
                    ? "grid min-w-0 grid-cols-1 items-stretch gap-3 @min-[560px]/resumes:grid-cols-2 @min-[850px]/resumes:grid-cols-3 @min-[1180px]/resumes:grid-cols-4"
                    : "space-y-2"
                }
              >
                {filteredResumes.map((r) => {
                  const data = normalize(r.data, emptyResume());
                  const job = jobs.find((j) => j.id === r.target_job_id);
                  const version = data.studio?.version;
                  const score = atsReadiness(data).score;
                  const baseCard =
                    view === "grid"
                      ? "flex h-full min-w-0 flex-col overflow-hidden rounded-xl border bg-card shadow-soft transition-shadow hover:shadow-md"
                      : "flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-3 sm:flex-row sm:items-center";
                  return (
                    <article key={r.id} className={baseCard}>
                      {view === "grid" && (
                        <button
                          type="button"
                          onClick={() => open(r.id)}
                          className="block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                          aria-label={`Edit ${r.title}`}
                        >
                          <ResumeThumbnail
                            data={data}
                            template={r.template}
                            title={r.title}
                            compact
                          />
                        </button>
                      )}
                      <div
                        className={cn(
                          "flex min-w-0 flex-1 flex-col",
                          view === "grid" ? "gap-2 p-3" : "gap-2 sm:flex-row sm:items-center",
                        )}
                      >
                        <div
                          className={cn(
                            "flex min-w-0 items-start gap-2",
                            view === "list" && "sm:flex-1",
                          )}
                        >
                          <div className="min-w-0 flex-1">
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <p title={r.title} className="truncate text-base font-semibold">
                                  {r.title}
                                </p>
                              </TooltipTrigger>
                              <TooltipContent>{r.title}</TooltipContent>
                            </Tooltip>
                            <p className="mt-0.5 truncate text-sm text-muted-foreground">
                              {job
                                ? `${job.company} · ${job.title}`
                                : r.target_role || "General resume"}
                            </p>
                            {view === "list" && (
                              <p className="mt-1 text-sm text-muted-foreground">
                                Updated{" "}
                                {new Date(r.updated_at).toLocaleDateString("en", {
                                  day: "numeric",
                                  month: "short",
                                  year: "numeric",
                                })}
                              </p>
                            )}
                          </div>
                          <DropdownMenu>
                            <DropdownMenuTrigger
                              aria-label={`More actions for ${r.title}`}
                              className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                              <MoreHorizontal className="size-4" />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={() => setRenaming(r)}>
                                <FileText className="size-4" /> Rename
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onSelect={() => {
                                  const duplicate = { ...data };
                                  delete duplicate.studio;
                                  create.mutate({
                                    title: `${r.title} (copy)`,
                                    target_role: r.target_role,
                                    template: r.template,
                                    target_job_id: r.target_job_id,
                                    data: duplicate,
                                  });
                                }}
                              >
                                <Copy className="size-4" /> Duplicate
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onSelect={() =>
                                  exportDocx(data, r.template, r.title).catch(() =>
                                    toast.error("Word export failed"),
                                  )
                                }
                              >
                                <Download className="size-4" /> Download Word
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                onSelect={() => setDeleting(r)}
                                className="text-destructive focus:text-destructive"
                              >
                                <Trash2 className="size-4" /> Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                        <div
                          className={cn(
                            "flex flex-wrap items-center gap-1.5",
                            view === "list" && "sm:w-56 sm:shrink-0",
                          )}
                        >
                          <span
                            className="rounded-md border bg-muted/40 px-2 py-1 text-xs text-muted-foreground"
                            title="CareerOS structural rubric, not an employer ATS score"
                          >
                            {view === "list"
                              ? "Structural completeness · not analyzed"
                              : data.studio?.changes?.length
                                ? `Structural completeness · ${score}%`
                                : "Not analyzed"}
                          </span>
                          {version ? (
                            <span className="rounded-md border border-primary/20 bg-primary/5 px-2 py-1 text-xs font-medium text-primary">
                              Optimized · v{version}
                            </span>
                          ) : (
                            <span className="rounded-md border px-2 py-1 text-xs text-muted-foreground">
                              Original
                            </span>
                          )}
                          {job && (
                            <span className="rounded-md border border-success/20 bg-success/5 px-2 py-1 text-xs text-success">
                              {jobAlignment(data, job).pct}% match
                            </span>
                          )}
                        </div>
                        {view === "grid" && (
                          <div className="mt-auto text-xs text-muted-foreground">
                            Updated{" "}
                            {new Date(r.updated_at).toLocaleDateString("en", {
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                            })}
                          </div>
                        )}
                        <div
                          className={cn(
                            "mt-auto flex items-center gap-2 border-t pt-2.5",
                            view === "list" && "sm:w-auto sm:border-0 sm:pt-0",
                          )}
                        >
                          <button
                            className={cn(btn, "min-h-10 flex-1 justify-center")}
                            onClick={() => open(r.id)}
                          >
                            <Pencil className="size-4" /> Edit
                          </button>
                          <button
                            className={cn(btn, "min-h-10 flex-1 justify-center")}
                            onClick={() => openOptimizer(r.id)}
                          >
                            <Sparkles className="size-4" /> Analyze
                          </button>
                          <button
                            className={cn(btn, "size-10 justify-center p-0")}
                            aria-label={`Download ${r.title} as Word`}
                            title="Download Word"
                            onClick={() =>
                              exportDocx(data, r.template, r.title).catch(() =>
                                toast.error("Word export failed"),
                              )
                            }
                          >
                            <Download className="size-4" />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </TooltipProvider>
        )}
      </section>

      <RenameDialog r={renaming} resumes={resumes} onClose={() => setRenaming(null)} />
      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete "{deleting?.title}"?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the resume. Your other resumes aren't affected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async () => {
                if (!deleting) return;
                try {
                  await deleteResume(deleting.id);
                  qc.invalidateQueries({ queryKey: ["resumes"] });
                  toast.success("Resume deleted");
                } catch (error) {
                  if (!isMaintenanceRejection(error)) toast.error("Couldn't delete. Try again.");
                }
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function RenameDialog({
  r,
  resumes,
  onClose,
}: {
  r: ResumeRecord | null;
  resumes: ResumeRecord[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const normalizedTitle = title.trim().toLocaleLowerCase();
  const duplicateTitle = Boolean(
    (r && normalizedTitle && error === duplicateResumeNameMessage) ||
    resumes.some(
      (resume) =>
        resume.title.trim().toLocaleLowerCase() === normalizedTitle && !sameResumeFamily(resume, r),
    ),
  );
  const suggestedTitle = duplicateTitle ? nextAvailableResumeTitle(title, resumes, r) : "";
  useEffect(() => {
    if (r) {
      setTitle(r.title);
      setError("");
    }
  }, [r]);
  return (
    <Dialog open={!!r} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Rename resume</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!r || !title.trim() || title.trim().length > 200 || duplicateTitle || saving)
              return;
            setSaving(true);
            setError("");
            try {
              await saveResume(r.id, { title: title.trim() });
              qc.invalidateQueries({ queryKey: ["resumes"] });
              toast.success("Renamed");
              onClose();
            } catch (renameError) {
              setError(
                renameError instanceof Error
                  ? renameError.message
                  : "Couldn't rename this resume. Check the name and try again.",
              );
            } finally {
              setSaving(false);
            }
          }}
        >
          <label className="block text-xs font-medium">
            Resume name
            <input
              className={cn(inputCls, "mt-1.5")}
              value={title}
              aria-invalid={duplicateTitle}
              onChange={(e) => {
                setTitle(e.target.value);
                setError("");
              }}
              required
              maxLength={200}
              autoFocus
            />
          </label>
          {duplicateTitle && (
            <p role="alert" className="text-xs text-destructive">
              {duplicateResumeNameMessage}{" "}
              <button
                type="button"
                className="font-medium underline"
                onClick={() => {
                  setTitle(suggestedTitle);
                  setError("");
                }}
              >
                {suggestedTitle}
              </button>
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className={btn}>
              Cancel
            </button>
            <button
              className={btnPrimary}
              disabled={saving || !title.trim() || title.trim().length > 200 || duplicateTitle}
            >
              {saving ? "Saving…" : "Save changes"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ───────────────────────── Editor workspace ───────────────────────── */

type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

function Workspace({ id }: { id: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const list = useQuery(resumesQuery);
  const record = list.data?.find((r) => r.id === id);

  if (list.isLoading)
    return (
      <div className="grid gap-6 lg:grid-cols-2">
        <Skeleton className="h-[70vh] rounded-xl" />
        <Skeleton className="h-[70vh] rounded-xl" />
      </div>
    );
  if (!record)
    return (
      <div className="mx-auto max-w-md rounded-2xl border bg-card p-8 text-center shadow-soft">
        <p className="font-semibold">Resume not found</p>
        <p className="mt-1 text-sm text-muted-foreground">It may have been deleted.</p>
        <button
          className={cn(btnPrimary, "mt-4")}
          onClick={() => {
            qc.invalidateQueries({ queryKey: ["resumes"] });
            navigate({ to: "/resumes", search: {} });
          }}
        >
          Back to my resumes
        </button>
      </div>
    );
  return <EditorWorkspace record={record} />;
}

function EditorWorkspace({ record }: { record: ResumeRecord }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [data, setData] = useState<ResumeData>(() => normalize(record.data, emptyResume()));
  const [template, setTemplate] = useState<TemplateId>(record.template);
  const [jobId, setJobId] = useState<string | null>(record.target_job_id);
  const [step, setStep] = useState(0);
  const [mobileView, setMobileView] = useState<"edit" | "preview">("edit");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [save, setSave] = useState<SaveState>("idle");
  const docRef = useRef<HTMLDivElement>(null);
  const latest = useRef({ data, template, jobId });
  latest.current = { data, template, jobId };

  const set = useCallback((fn: (d: ResumeData) => ResumeData) => {
    setData(fn);
    setSave("dirty");
  }, []);
  const role = data.personal.title || record.target_role || "";

  const persist = useCallback(async () => {
    setSave("saving");
    try {
      const { data: d, template: t, jobId: j } = latest.current;
      await saveResume(record.id, { data: d, template: t, target_job_id: j });
      setSave("saved");
      qc.invalidateQueries({ queryKey: ["resumes"] });
    } catch {
      setSave("error");
    }
  }, [record.id, qc]);

  // Autosave 1.2s after the last change.
  useEffect(() => {
    if (save !== "dirty") return;
    const t = setTimeout(persist, 1200);
    return () => clearTimeout(t);
  }, [save, data, template, jobId, persist]);

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (save === "dirty" || save === "saving") e.preventDefault();
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [save]);

  const done = sectionDone(data);
  const stepDone = [
    (done.personal + done.summary) / 2,
    Math.max(done.experience, done.projects),
    (done.skills + done.education) / 2,
    1,
    1,
  ];
  const progress = Math.round((100 * stepDone.slice(0, 3).reduce((a, b) => a + b, 0)) / 3);

  async function downloadPdf() {
    if (!docRef.current) return;
    try {
      await exportPdf(docRef.current, template, record.title);
      toast.message("In the print window, choose “Save as PDF” as the destination.");
    } catch {
      toast.error("Couldn't open the PDF export. Try again.");
    }
  }
  async function downloadDocx() {
    try {
      await exportDocx(data, template, record.title);
      toast.success("Word document downloaded");
    } catch {
      toast.error("Word export failed. Try again.");
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Resume builder"
        title="Resume Builder"
        sub="Build a professional resume, tailor it to your target role, and export it when you're ready."
        right={
          <div className="flex flex-wrap items-center gap-2">
            <SaveIndicator state={save} onRetry={persist} />
            <button className={btn} onClick={() => navigate({ to: "/resumes", search: {} })}>
              <ChevronLeft className="size-4" /> My resumes
            </button>
            <button className={btn} onClick={persist} disabled={save === "saving"}>
              <Save className="size-4" /> Save
            </button>
            <button
              className={cn(btn, "hidden md:inline-flex xl:hidden")}
              onClick={() => setPreviewOpen(true)}
            >
              <Eye className="size-4" /> Preview
            </button>
            <button className={btnPrimary} onClick={downloadPdf}>
              <FileDown className="size-4" /> Download PDF
            </button>
          </div>
        }
      />

      {/* Step bar */}
      <div className="-mt-4 mb-6 rounded-xl border bg-card p-3 shadow-soft">
        <div className="flex items-center justify-between px-1 pb-2 text-xs text-muted-foreground">
          <span>{record.title}</span>
          <span>{progress}% complete</span>
        </div>
        <div className="mb-3 h-1 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary transition-all duration-500"
            style={{ width: `${progress}%` }}
          />
        </div>
        <ol className="grid grid-cols-5 gap-1">
          {STEPS.map((s, i) => (
            <li key={s}>
              <button
                onClick={() => setStep(i)}
                aria-current={i === step ? "step" : undefined}
                className={cn(
                  "flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs transition-colors",
                  i === step
                    ? "bg-accent font-medium text-accent-foreground"
                    : "text-muted-foreground hover:bg-muted",
                )}
              >
                <span
                  className={cn(
                    "grid size-5 shrink-0 place-items-center rounded-full border text-[10px] tabular-nums",
                    stepDone[i]! >= 1 && i < 3
                      ? "border-success bg-success text-primary-foreground"
                      : i === step
                        ? "border-primary text-primary"
                        : "",
                  )}
                >
                  {stepDone[i]! >= 1 && i < 3 ? <Check className="size-3" /> : i + 1}
                </span>
                <span className="hidden truncate lg:inline">{s}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>

      {/* Mobile switch */}
      <div className="mb-4 grid grid-cols-2 rounded-lg border bg-card p-1 md:hidden">
        {(["edit", "preview"] as const).map((v) => (
          <button
            key={v}
            onClick={() => setMobileView(v)}
            className={cn(
              "rounded-md py-1.5 text-sm",
              mobileView === v && "bg-accent font-medium text-accent-foreground",
            )}
          >
            {v === "edit" ? "Edit resume" : "Preview resume"}
          </button>
        ))}
      </div>

      <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,0.75fr)] xl:grid-cols-[48fr_52fr]">
        <div className={cn("min-w-0 space-y-4", mobileView === "preview" && "hidden md:block")}>
          {step < 3 && <Editor key={step} data={data} set={set} step={step} role={role} />}
          {step === 3 && (
            <DesignStep
              data={data}
              set={set}
              template={template}
              setTemplate={(t) => {
                setTemplate(t);
                setSave("dirty");
              }}
              jobId={jobId}
              setJobId={(j) => {
                setJobId(j);
                setSave("dirty");
              }}
            />
          )}
          {step === 4 && <DownloadStep data={data} onPdf={downloadPdf} onDocx={downloadDocx} />}
          <div className="flex justify-between pt-2">
            <button className={btn} disabled={step === 0} onClick={() => setStep(step - 1)}>
              <ChevronLeft className="size-4" /> Back
            </button>
            {step < STEPS.length - 1 && (
              <button className={btnPrimary} onClick={() => setStep(step + 1)}>
                Next: {STEPS[step + 1]} <ChevronRight className="size-4" />
              </button>
            )}
          </div>
        </div>
        <div className={cn("min-w-0", mobileView === "edit" && "hidden md:block")}>
          <div className="sticky top-20 h-[calc(100vh-6.5rem)] min-h-[520px]">
            <ResumePreview ref={docRef} data={data} template={template} />
          </div>
        </div>
      </div>

      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="h-[92vh] max-w-4xl p-0">
          <DialogTitle className="sr-only">Resume preview</DialogTitle>
          <div className="h-full pt-10">
            <ResumePreview data={data} template={template} />
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function SaveIndicator({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  if (state === "saving")
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" /> Saving…
      </span>
    );
  if (state === "saved")
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-success">
        <CheckCircle2 className="size-3.5" /> Saved
      </span>
    );
  if (state === "dirty")
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        <CircleDashed className="size-3.5" /> Unsaved changes
      </span>
    );
  if (state === "error")
    return (
      <button
        onClick={onRetry}
        className="inline-flex items-center gap-1.5 text-xs text-destructive hover:underline"
      >
        <AlertCircle className="size-3.5" /> Save failed — retry
      </button>
    );
  return null;
}

/* ───────────────────────── Step 4: design & tailoring ───────────────────────── */

function DesignStep({
  data,
  set,
  template,
  setTemplate,
  jobId,
  setJobId,
}: {
  data: ResumeData;
  set: (fn: (d: ResumeData) => ResumeData) => void;
  template: TemplateId;
  setTemplate: (t: TemplateId) => void;
  jobId: string | null;
  setJobId: (j: string | null) => void;
}) {
  const { data: saved } = useQuery(savedJobsQuery);
  const catalog = useQuery(jobCatalogQuery);
  const savedIds = new Set((saved ?? []).map((s) => s.job_id));
  const jobs = [...(catalog.data?.jobs ?? [])].sort(
    (a, b) => Number(savedIds.has(b.id)) - Number(savedIds.has(a.id)),
  );
  const job = jobs.find((j) => j.id === jobId);
  const align = useMemo(() => (job ? jobAlignment(data, job) : null), [data, job]);
  const q = useMemo(() => qualityChecks(data), [data]);
  const ex = new Set(data.exclude ?? []);
  const toggleEx = (id: string) =>
    set((d) => {
      const s = new Set(d.exclude ?? []);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      return { ...d, exclude: [...s] };
    });

  return (
    <div className="space-y-4">
      <Card title="Template" sub="Switch any time — your content stays the same.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {TEMPLATES.map((t) => (
            <button
              key={t.id}
              onClick={() => setTemplate(t.id)}
              aria-pressed={template === t.id}
              className={cn(
                "rounded-lg border p-2 text-left transition-all",
                template === t.id
                  ? "border-primary ring-2 ring-primary/25"
                  : "hover:border-foreground/20",
              )}
            >
              <div className="h-24 overflow-hidden rounded border bg-muted/50">
                <div className="pointer-events-none w-[210mm] origin-top-left scale-[0.15]">
                  <ResumeDocument data={data} template={t.id} />
                </div>
              </div>
              <p className="mt-2 flex items-center gap-1 text-xs font-medium">
                {template === t.id && <Check className="size-3 text-primary" />}
                {t.name}
              </p>
              <p className="text-[11px] text-muted-foreground">{t.hint}</p>
            </button>
          ))}
        </div>
      </Card>

      <Card title="Section order" sub="Move sections to put your strongest material first.">
        <SectionOrder data={data} set={set} />
      </Card>

      <Card
        title="Tailor resume to a job"
        sub="Compares this resume with the skills a job lists. It never adds skills for you."
        icon={Target}
      >
        <select
          value={jobId ?? ""}
          onChange={(e) => setJobId(e.target.value || null)}
          className={inputCls}
        >
          <option value="">General resume for {data.personal.title || "my target role"}</option>
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {savedIds.has(j.id) ? "★ " : ""}
              {j.company} — {j.title}
            </option>
          ))}
        </select>
        {job && align && (
          <div className="mt-4 space-y-4">
            <div className="flex items-center gap-4 rounded-lg bg-surface p-4">
              <p className="text-3xl font-semibold tabular-nums">{align.pct}%</p>
              <p className="text-xs text-muted-foreground">
                Job alignment: {align.present.length} of the {job.skills.length} skills{" "}
                {job.company} lists appear in your resume text. This is a keyword check, not a
                chance of being hired.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Chips
                label="Already in your resume"
                items={align.present}
                tone="ok"
                empty="None yet"
              />
              <Chips
                label="Listed by employer, not in your resume"
                items={align.missing}
                tone="miss"
                empty="All covered"
              />
            </div>
            {align.missing.length > 0 && (
              <p className="text-xs text-muted-foreground">
                Add a missing skill only if you genuinely have it — ideally with a project or
                experience that shows it.
              </p>
            )}
            {(data.projects.length > 0 || data.experience.length > 0) && (
              <div>
                <p className="mb-2 text-xs font-medium">Choose what to include in this version</p>
                <ul className="divide-y rounded-lg border text-sm">
                  {[
                    ...data.experience.map((e) => ({
                      id: e.id,
                      label: e.title || "Untitled position",
                      rel: align.experience.includes(e),
                    })),
                    ...data.projects.map((p) => ({
                      id: p.id,
                      label: p.name || "Untitled project",
                      rel: align.projects.includes(p),
                    })),
                  ].map((it) => (
                    <li key={it.id}>
                      <label className="flex items-center gap-2 px-3 py-2">
                        <input
                          type="checkbox"
                          checked={!ex.has(it.id)}
                          onChange={() => toggleEx(it.id)}
                        />
                        <span className="flex-1">{it.label}</span>
                        {it.rel && (
                          <span className="rounded bg-success/10 px-1.5 py-0.5 text-[10px] font-medium text-success">
                            Relevant
                          </span>
                        )}
                      </label>
                    </li>
                  ))}
                </ul>
                <button
                  className="mt-2 text-xs font-medium text-primary hover:underline"
                  onClick={() =>
                    set((d) => ({
                      ...d,
                      projects: [...d.projects].sort(
                        (a, b) =>
                          Number(align.projects.includes(b)) - Number(align.projects.includes(a)),
                      ),
                    }))
                  }
                >
                  Put relevant projects first
                </button>
              </div>
            )}
          </div>
        )}
      </Card>

      <Card
        title="Resume quality"
        sub="Formatting and completeness checks — separate from job alignment above."
      >
        <div className="mb-3 flex items-center gap-3">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-success transition-all"
              style={{ width: `${q.score}%` }}
            />
          </div>
          <span className="text-xs tabular-nums text-muted-foreground">
            {q.tips.filter((t) => t.ok).length}/{q.tips.length} checks
          </span>
        </div>
        <ul className="space-y-1.5 text-sm">
          {[...q.tips]
            .sort((a, b) => Number(a.ok) - Number(b.ok))
            .map((t) => (
              <li key={t.text} className="flex items-start gap-2">
                {t.ok ? (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                ) : (
                  <AlertCircle className="mt-0.5 size-4 shrink-0 text-warning" />
                )}
                <span className={cn(t.ok && "text-muted-foreground")}>{t.text}</span>
              </li>
            ))}
        </ul>
        <p className="mt-3 text-[11px] text-muted-foreground">
          These checks help readability; no tool can guarantee how an employer's screening system
          will score a resume.
        </p>
      </Card>
    </div>
  );
}

function Card({
  title,
  sub,
  children,
  icon: Icon,
}: {
  title: string;
  sub?: string;
  children: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
}) {
  return (
    <section className="rounded-xl border bg-card p-4 shadow-soft">
      <div className="mb-3 flex items-start gap-2">
        {Icon && <Icon className="mt-0.5 size-4 text-primary" />}
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

function Chips({
  label,
  items,
  tone,
  empty,
}: {
  label: string;
  items: string[];
  tone: "ok" | "miss";
  empty: string;
}) {
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {items.length ? (
          items.map((s) => (
            <span
              key={s}
              className={cn(
                "rounded-md border px-2 py-0.5 text-xs",
                tone === "ok"
                  ? "border-success/20 bg-success/10 text-success"
                  : "border-warning/30 bg-warning/10 text-warning",
              )}
            >
              {s}
            </span>
          ))
        ) : (
          <span className="text-xs text-muted-foreground">{empty}</span>
        )}
      </div>
    </div>
  );
}

/* ───────────────────────── Step 5: download ───────────────────────── */

function DownloadStep({
  data,
  onPdf,
  onDocx,
}: {
  data: ResumeData;
  onPdf: () => void;
  onDocx: () => void;
}) {
  const q = qualityChecks(data);
  const open = q.tips.filter((t) => !t.ok);
  return (
    <div className="space-y-4">
      {open.length > 0 && (
        <div className="rounded-xl border border-warning/30 bg-warning/5 p-4 text-sm">
          <p className="font-medium">
            {open.length} suggestion{open.length > 1 ? "s" : ""} before you download
          </p>
          <ul className="mt-1 list-disc pl-5 text-muted-foreground">
            {open.slice(0, 3).map((t) => (
              <li key={t.text}>{t.text}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <button
          onClick={onPdf}
          className="rounded-xl border bg-card p-5 text-left shadow-soft lift"
        >
          <FileDown className="size-5 text-primary" />
          <p className="mt-3 font-medium">Download PDF</p>
          <p className="mt-1 text-xs text-muted-foreground">
            A4, selectable text and working links. Opens your browser's print window — pick “Save as
            PDF”.
          </p>
        </button>
        <button
          onClick={onDocx}
          className="rounded-xl border bg-card p-5 text-left shadow-soft lift"
        >
          <FileText className="size-5 text-primary" />
          <p className="mt-3 font-medium">Download Word (.docx)</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Editable in Microsoft Word, Google Docs and LibreOffice. Layout follows your template's
            fonts and headings.
          </p>
        </button>
      </div>
    </div>
  );
}
