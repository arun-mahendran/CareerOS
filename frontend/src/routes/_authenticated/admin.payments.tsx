import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  AdminPage,
  Empty,
  FilterSelect,
  Pager,
  Panel,
  StatCard,
  StatusBadge,
  Table,
  btn,
  td,
} from "@/components/admin/ui";
import { BackendRequired } from "@/components/admin/backend-required";
import { USE_API, admin, type AdminPaymentMode, type AdminPaymentTotals } from "@/services/backend";

const PAGE_SIZE = 25;

export const Route = createFileRoute("/_authenticated/admin/payments")({
  head: () => ({
    meta: [
      { title: "Payments — CareerOS Admin" },
      { name: "description", content: "Review verified CareerOS Razorpay payments." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Payments,
});

function formatMoney(paise: number, currency = "INR") {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleString() : "—";
}

function ModeValues({
  live,
  test,
  format,
}: {
  live: AdminPaymentTotals;
  test: AdminPaymentTotals;
  format: (totals: AdminPaymentTotals) => string;
}) {
  return (
    <dl className="mt-2 space-y-1 text-sm">
      <div className="flex items-center justify-between gap-2">
        <dt className="text-xs font-medium text-muted-foreground">Live</dt>
        <dd className="font-semibold tabular-nums">{format(live)}</dd>
      </div>
      <div className="flex items-center justify-between gap-2">
        <dt className="text-xs font-medium text-warning">Test</dt>
        <dd className="font-semibold tabular-nums">{format(test)}</dd>
      </div>
    </dl>
  );
}

function Payments() {
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [status, setStatus] = useState("");
  const [mode, setMode] = useState<AdminPaymentMode | "">("");
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["admin", "payments", start, end, status, mode, page],
    queryFn: () =>
      admin.payments({
        ...(start ? { start } : {}),
        ...(end ? { end } : {}),
        ...(status ? { status } : {}),
        ...(mode ? { mode } : {}),
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      }),
    enabled: USE_API,
  });

  if (!USE_API) {
    return (
      <BackendRequired
        title="Payments"
        sub="Verified Razorpay transactions, refunds, and premium access."
        crumbs={[{ label: "Payments" }]}
      />
    );
  }

  const live = query.data?.summary.LIVE;
  const test = query.data?.summary.TEST;
  const unclassified = query.data?.summary.UNCLASSIFIED;
  const unknownModeCount =
    (unclassified?.successful_count ?? 0) + (unclassified?.failed_pending_count ?? 0);
  const pageCount = Math.max(1, Math.ceil((query.data?.total ?? 0) / PAGE_SIZE));
  const setFilter = (update: () => void) => {
    update();
    setPage(1);
  };

  return (
    <AdminPage
      title="Payments"
      crumbs={[{ label: "Payments" }]}
      sub="Server-verified Razorpay transactions and recorded refunds. This page is read-only."
      live
    >
      <p className="mb-4 rounded-lg border border-warning/30 bg-warning/5 px-4 py-3 text-xs text-muted-foreground">
        Live and Test totals are shown separately. Test and unknown-mode payments never contribute
        to Live revenue. Summary cards use the selected date range and are not changed by the status
        or mode record filters.
      </p>
      {unknownModeCount > 0 && (
        <p
          role="status"
          className="mb-4 rounded-lg border border-warning/30 bg-warning/5 px-4 py-3 text-xs text-muted-foreground"
        >
          {unknownModeCount} payment {unknownModeCount === 1 ? "record has" : "records have"} an
          unknown mode. These records remain visible in Payment records and are excluded from Live
          and Test totals.
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          label="Verified paid"
          value={
            live && test ? (
              <ModeValues
                live={live}
                test={test}
                format={(totals) => formatMoney(totals.paid_paise)}
              />
            ) : (
              "—"
            )
          }
          hint="Gross amount of successful verified payments"
        />
        <StatCard
          label="Net revenue"
          value={
            live && test ? (
              <ModeValues
                live={live}
                test={test}
                format={(totals) => formatMoney(totals.net_revenue_paise)}
              />
            ) : (
              "—"
            )
          }
          hint="Verified paid less processed refunds"
        />
        <StatCard
          label="Successful payments"
          value={
            live && test ? (
              <ModeValues
                live={live}
                test={test}
                format={(totals) => `${totals.successful_count}`}
              />
            ) : (
              "—"
            )
          }
          hint="Server-verified captured transactions"
        />
        <StatCard
          label="Failed / pending"
          value={
            live && test ? (
              <ModeValues
                live={live}
                test={test}
                format={(totals) => `${totals.failed_pending_count}`}
              />
            ) : (
              "—"
            )
          }
          hint="Not included in revenue"
        />
        <StatCard
          label="Processed refunds"
          value={
            live && test ? (
              <ModeValues
                live={live}
                test={test}
                format={(totals) => formatMoney(totals.refunds_paise)}
              />
            ) : (
              "—"
            )
          }
          hint="Refunds reduce net revenue"
        />
      </div>

      <Panel
        title="Payment records"
        sub="Customer identity and status come from CareerOS records; payment status is confirmed server-side."
        className="mt-6"
        right={
          query.data ? (
            <span className="text-xs text-muted-foreground">{query.data.total} records</span>
          ) : undefined
        }
      >
        <div className="flex flex-wrap items-end gap-3 border-b px-5 py-3">
          <label className="grid gap-1 text-xs text-muted-foreground">
            From
            <input
              aria-label="Payment date from"
              type="date"
              value={start}
              onChange={(event) => setFilter(() => setStart(event.target.value))}
              className="rounded-lg border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            To
            <input
              aria-label="Payment date to"
              type="date"
              value={end}
              onChange={(event) => setFilter(() => setEnd(event.target.value))}
              className="rounded-lg border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </label>
          <FilterSelect
            label="Statuses"
            value={status}
            options={["SUCCEEDED", "FAILED", "PENDING"]}
            onChange={(value) => setFilter(() => setStatus(value))}
          />
          <FilterSelect
            label="Modes"
            value={mode}
            options={["LIVE", "TEST", "UNCLASSIFIED"]}
            onChange={(value) => setFilter(() => setMode(value as AdminPaymentMode | ""))}
          />
        </div>

        {query.isPending ? (
          <div role="status" className="p-6 text-sm text-muted-foreground">
            Loading payment records…
          </div>
        ) : query.isError || !query.data ? (
          <div role="alert" className="p-6 text-sm">
            <p className="mb-3 text-destructive">Payment records could not be loaded.</p>
            <button className={btn} onClick={() => query.refetch()}>
              Try again
            </button>
          </div>
        ) : query.data.payments.length === 0 ? (
          <Empty text="No payments match these filters." />
        ) : (
          <>
            <Table
              head={[
                "Customer",
                "Amount",
                "Status",
                "Mode",
                "Payment date",
                "Razorpay references",
                "Premium access",
                "Refunds",
              ]}
            >
              {query.data.payments.map((payment) => (
                <tr key={payment.id} className="align-top hover:bg-surface">
                  <td className={td}>
                    <span className="block font-medium">
                      {payment.customer_name || "Name unavailable"}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {payment.customer_email}
                    </span>
                  </td>
                  <td className={`${td} font-medium tabular-nums`}>
                    {formatMoney(payment.amount_paise, payment.currency)}
                  </td>
                  <td className={td}>
                    <StatusBadge
                      status={
                        payment.status === "SUCCEEDED"
                          ? "Succeeded"
                          : payment.status === "FAILED"
                            ? "Failed"
                            : "Pending"
                      }
                    />
                  </td>
                  <td className={td}>
                    <StatusBadge
                      status={
                        payment.mode === "LIVE"
                          ? "Live"
                          : payment.mode === "TEST"
                            ? "Test"
                            : "Unknown mode"
                      }
                    />
                    <span className="sr-only">
                      {payment.mode === "LIVE"
                        ? "Live mode"
                        : payment.mode === "TEST"
                          ? "Test mode"
                          : "Unknown mode"}
                    </span>
                  </td>
                  <td className={`${td} text-xs text-muted-foreground`}>
                    {payment.captured_at ? (
                      formatDate(payment.captured_at)
                    ) : (
                      <>
                        <span className="block">Not captured</span>
                        <span className="mt-1 block">Order: {formatDate(payment.created_at)}</span>
                      </>
                    )}
                  </td>
                  <td className={`${td} max-w-56 whitespace-normal text-xs`}>
                    <span className="block break-all text-muted-foreground">
                      Order: {payment.razorpay_order_id ?? "—"}
                    </span>
                    <span className="mt-1 block break-all text-muted-foreground">
                      Payment: {payment.razorpay_payment_id ?? "—"}
                    </span>
                  </td>
                  <td className={`${td} text-xs`}>
                    {payment.premium_access ? (
                      <>
                        <StatusBadge
                          status={
                            payment.premium_access.active
                              ? "Active"
                              : payment.premium_access.plan === "PREMIUM"
                                ? "Expired"
                                : "Free"
                          }
                        />
                        <span className="mt-1 block text-muted-foreground">
                          {payment.premium_access.active
                            ? "Premium access active"
                            : payment.premium_access.plan === "PREMIUM"
                              ? "Premium access expired"
                              : "Free plan"}
                        </span>
                        {payment.premium_access.expires_at && (
                          <span className="block text-muted-foreground">
                            Expires {formatDate(payment.premium_access.expires_at)}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-muted-foreground">Unavailable</span>
                    )}
                  </td>
                  <td className={`${td} text-xs`}>
                    {payment.refunds.length ? (
                      <>
                        <span className="font-medium tabular-nums">
                          {formatMoney(payment.refunded_amount_paise, payment.currency)}
                        </span>
                        {payment.refunds.map((refund) => (
                          <span key={refund.id} className="mt-1 block text-muted-foreground">
                            {formatMoney(refund.amount_paise, refund.currency)} · {refund.status}
                            <span className="block break-all">{refund.id}</span>
                            {refund.refunded_at && (
                              <span className="block">{formatDate(refund.refunded_at)}</span>
                            )}
                          </span>
                        ))}
                      </>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
            <Pager page={page} pages={pageCount} total={query.data.total} setPage={setPage} />
          </>
        )}
      </Panel>
    </AdminPage>
  );
}
