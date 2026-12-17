import type { InsightDistribution } from "@/services/backend";

type CompanyInsightDistributionProps = {
  title: string;
  data: InsightDistribution;
  explainMissingEmploymentTypes?: boolean;
};

function percentage(count: number, total: number) {
  if (total <= 0) return 0;
  return Math.round((count / total) * 1000) / 10;
}

export function CompanyInsightDistribution({
  title,
  data,
  explainMissingEmploymentTypes = false,
}: CompanyInsightDistributionProps) {
  const hasNoSpecifiedData = data.total > 0 && data.known === 0;

  return (
    <section className="flex h-full min-w-0 flex-col rounded-2xl border bg-card p-5 shadow-soft">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-bold">{title}</h2>
          {data.total > 0 && data.known < data.total && (
            <p className="mt-1 text-xs text-muted-foreground">
              Specified for {data.known} of {data.total} open positions
            </p>
          )}
        </div>
        <span className="rounded-full bg-muted px-2.5 py-1 text-xs tabular-nums text-muted-foreground">
          {data.total} jobs
        </span>
      </div>

      {data.total === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">No active positions to analyze.</p>
      ) : (
        <div className="mt-4 space-y-3">
          {hasNoSpecifiedData && explainMissingEmploymentTypes && (
            <p className="text-sm text-muted-foreground">
              No employment type information is available; all {data.total} open positions are not
              specified.
            </p>
          )}
          {data.items.map((item) => {
            const unspecified = ["unknown", "not specified"].includes(
              item.name.trim().toLowerCase(),
            );
            const label = unspecified ? "Not specified" : item.name;
            const itemPercentage = percentage(item.count, data.total);

            return (
              <div key={item.name} className="space-y-1.5">
                <div className="flex min-w-0 items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate">{label}</span>
                  <span className="flex shrink-0 items-center gap-3 text-xs tabular-nums text-muted-foreground">
                    <span>{item.count} jobs</span>
                    <span className="w-12 text-right">{itemPercentage}%</span>
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label={`${label} share of open positions`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={itemPercentage}
                  className="h-2 overflow-hidden rounded-full bg-muted"
                >
                  <div
                    className={`h-full rounded-full ${
                      unspecified ? "bg-muted-foreground/50" : "bg-primary"
                    }`}
                    style={{ width: `${itemPercentage}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
