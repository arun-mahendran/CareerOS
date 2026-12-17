import type { ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import type { CompanyRecord } from "@/services/backend";

type CompanyAtAGlanceProps = {
  company: CompanyRecord;
  openPositions: number;
  verifiedPostingCoverage: number;
  lastSuccessfulSync: string | null;
  jobSources: string[];
};

function available(value: string | null | undefined): value is string {
  return Boolean(
    value?.trim() && !["not specified", "unknown", "n/a"].includes(value.trim().toLowerCase()),
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 border-b py-3 last:border-b-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words text-sm font-medium">{children}</dd>
    </div>
  );
}

export function CompanyAtAGlance({
  company,
  openPositions,
  verifiedPostingCoverage,
  lastSuccessfulSync,
  jobSources,
}: CompanyAtAGlanceProps) {
  const hasDescription = available(company.description);
  const hasIndustry = available(company.industry);
  const hasHeadquarters = available(company.headquarters);
  const hasSize = available(company.size);
  const hasWebsite = available(company.website_url);
  const hasCareersPage = available(company.careers_url);

  return (
    <section className="rounded-2xl border bg-card p-4 shadow-soft sm:p-5 xl:h-full">
      <h2 className="font-bold">Company at a glance</h2>
      {hasDescription && (
        <dl className="mt-3 border-b pb-3">
          <dt className="text-xs text-muted-foreground">Company description</dt>
          <dd className="mt-0.5 whitespace-pre-line text-sm leading-relaxed text-foreground">
            {company.description}
          </dd>
        </dl>
      )}
      <dl className={`grid gap-x-6 gap-y-1 sm:grid-cols-2 ${hasDescription ? "mt-2" : "mt-3"}`}>
        {hasIndustry && <Detail label="Industry">{company.industry}</Detail>}
        {hasHeadquarters && <Detail label="Headquarters">{company.headquarters}</Detail>}
        {hasSize && <Detail label="Company size">{company.size}</Detail>}
        <Detail label="Hiring status">
          {openPositions > 0 ? "Actively hiring" : "No current openings"}
        </Detail>
        {jobSources.length > 0 && <Detail label="Job source">{jobSources.join(", ")}</Detail>}
        {openPositions > 0 && (
          <Detail label="Verified posting date coverage">
            {verifiedPostingCoverage} of {openPositions} positions (
            {Math.round((verifiedPostingCoverage / openPositions) * 100)}%)
          </Detail>
        )}
        {lastSuccessfulSync && (
          <Detail label="Last successful synchronization">{lastSuccessfulSync}</Detail>
        )}
        {hasWebsite && (
          <Detail label="Official website">
            <a
              href={company.website_url!}
              target="_blank"
              rel="noreferrer"
              className="inline-flex max-w-full items-center gap-1 text-primary hover:underline"
            >
              <span className="truncate">{company.website_url}</span>
              <ExternalLink className="size-3 shrink-0" />
            </a>
          </Detail>
        )}
        {hasCareersPage && (
          <Detail label="Careers page">
            <a
              href={company.careers_url!}
              target="_blank"
              rel="noreferrer"
              className="inline-flex max-w-full items-center gap-1 text-primary hover:underline"
            >
              <span className="truncate">{company.careers_url}</span>
              <ExternalLink className="size-3 shrink-0" />
            </a>
          </Detail>
        )}
      </dl>
    </section>
  );
}
