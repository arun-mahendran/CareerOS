import type { ResumeData } from "./model";

export const MAX_ANALYSIS_JOB_DESCRIPTION_LENGTH = 8000;
export const MAX_ANALYSIS_ROLE_LENGTH = 160;
export const MAX_ANALYSIS_RESUME_LENGTH = 30000;

export function jobDescriptionForAnalysis(job: { about: string; responsibilities: string[] }) {
  return [job.about, ...job.responsibilities]
    .filter(Boolean)
    .join("\n")
    .slice(0, MAX_ANALYSIS_JOB_DESCRIPTION_LENGTH);
}

export function buildResumeAnalysisPayload(
  data: ResumeData,
  role: string | null | undefined,
  jobDescription: string,
) {
  const excluded = new Set(data.exclude ?? []);
  const resume = {
    personal: data.personal,
    summary: data.summary,
    experience: data.experience.filter((item) => !excluded.has(item.id)),
    projects: data.projects.filter((item) => !excluded.has(item.id)),
    skills: data.skills,
    education: data.education,
    certifications: data.certifications,
    achievements: data.achievements,
  };
  const payload = {
    resume,
    role: role?.slice(0, MAX_ANALYSIS_ROLE_LENGTH) || undefined,
    job_description:
      jobDescription.trim().slice(0, MAX_ANALYSIS_JOB_DESCRIPTION_LENGTH) || undefined,
  };
  return { payload, resume };
}

export function resumeExceedsAnalysisLimit(resume: Record<string, unknown>) {
  const serialized = JSON.stringify(resume);
  if (!serialized) return false;
  const asciiLength = Array.from(serialized).reduce((length, character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return length + (codePoint > 0xffff ? 12 : codePoint > 0x7f ? 6 : 1);
  }, 0);
  return asciiLength > MAX_ANALYSIS_RESUME_LENGTH;
}
