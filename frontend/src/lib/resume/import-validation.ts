export const RESUME_IMPORT_MAX_BYTES = 3 * 1024 * 1024;

export function getResumeImportFileError(file: Pick<File, "name" | "size">): string | null {
  if (!/\.(pdf|docx)$/i.test(file.name)) return "Choose a PDF or DOCX file.";
  if (file.size > RESUME_IMPORT_MAX_BYTES) return "The file is larger than the 3 MB limit.";
  return null;
}
