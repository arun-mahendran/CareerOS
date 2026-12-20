// Resume persistence. Swap these functions for src/services/api.ts calls
// once the FastAPI server is hosted; the editor only depends on this module.
import { queryOptions } from "@tanstack/react-query";
import { db, USE_API } from "@/services/backend";
import { request } from "@/services/api";
import type { ResumeData, TemplateId } from "./model";

export type ResumeRecord = {
  id: string;
  title: string;
  target_role: string | null;
  template: TemplateId;
  target_job_id: string | null;
  data: ResumeData | null;
  updated_at: string;
};

export type ResumeCreateInput = Partial<Omit<ResumeRecord, "id" | "updated_at">> & {
  /** Backend-only creation control; the backend generates the title when true. */
  auto_name?: boolean;
};

export type ResumeImportDraft = { data: ResumeData; warnings: string[]; unmapped_content: string };

export async function parseResumeImport(file: File): Promise<ResumeImportDraft> {
  if (!USE_API) throw new Error("Resume import requires the CareerOS API service, which is not configured for this workspace.");
  return request<ResumeImportDraft>("/data/resumes/import/parse", {
    method: "POST",
    body: (() => { const form = new FormData(); form.append("upload", file); return form; })(),
  });
}

export async function saveResumeImport(input: { id: string; target_role: string | null; data: ResumeData }): Promise<ResumeRecord> {
  if (!USE_API) throw new Error("Resume import requires the CareerOS API service, which is not configured for this workspace.");
  const [created] = await request<ResumeRecord[]>("/data/resumes/import/save", {
    method: "POST",
    body: input,
    maintenanceAction: "save",
  });
  if (!created) throw new Error("Resume import returned no document.");
  return created;
}

// The generated types don't include this table yet.
const table = () => db.from("resumes");
const COLS = "id, title, target_role, template, target_job_id, data, updated_at";

export const resumesQuery = queryOptions({
  queryKey: ["resumes"],
  queryFn: async (): Promise<ResumeRecord[]> => {
    const { data, error } = await table().select(COLS).order("updated_at", { ascending: false });
    if (error) throw error;
    return data ?? [];
  },
});

export async function createResume(input: ResumeCreateInput): Promise<ResumeRecord> {
  const { auto_name, ...resumeInput } = input;
  if (USE_API) {
    const [created] = await request<ResumeRecord[]>("/data/resumes", {
      method: "POST",
      body: { rows: [{ ...resumeInput, ...(auto_name ? { auto_name: true } : {}) }] },
      maintenanceAction: "save",
    });
    if (!created) throw new Error("Resume creation returned no document.");
    return created;
  }
  const { data, error } = await table().insert(resumeInput).select(COLS).single();
  if (error) throw error;
  return data;
}

export async function saveResume(id: string, patch: Partial<Omit<ResumeRecord, "id" | "updated_at">>): Promise<ResumeRecord> {
  if (USE_API) {
    const updated = await request<ResumeRecord[]>(`/data/resumes?eq.id=${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: patch,
      maintenanceAction: "save",
    });
    if (!updated[0]) throw new Error("Resume not found.");
    return updated[0];
  }
  const { data, error } = await table().update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id).select(COLS).single();
  if (error) throw error;
  return data;
}

export async function deleteResume(id: string) {
  const { error } = await table().delete().eq("id", id);
  if (error) throw error;
}
