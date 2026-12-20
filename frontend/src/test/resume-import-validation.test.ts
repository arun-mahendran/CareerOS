import { describe, expect, it } from "vitest";

import { getResumeImportFileError, RESUME_IMPORT_MAX_BYTES } from "@/lib/resume/import-validation";

describe("resume import file size validation", () => {
  it.each(["resume.pdf", "resume.docx"])("accepts %s at the 3 MiB boundary", (name) => {
    expect(RESUME_IMPORT_MAX_BYTES).toBe(3 * 1024 * 1024);
    expect(getResumeImportFileError({ name, size: RESUME_IMPORT_MAX_BYTES })).toBeNull();
  });

  it.each(["resume.pdf", "resume.docx"])("rejects %s one byte over the 3 MiB boundary", (name) => {
    expect(getResumeImportFileError({ name, size: RESUME_IMPORT_MAX_BYTES + 1 }))
      .toBe("The file is larger than the 3 MB limit.");
  });
});
