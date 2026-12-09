import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Clock3, XCircle } from "lucide-react";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { subscription, USE_API } from "@/services/backend";

export const Route = createFileRoute("/_authenticated/premium/payment-status/$transactionId")({
  head: () => ({ meta: [{ title: "Payment status — CareerOS" }] }),
  component: PaymentStatusPage,
});

function PaymentStatusPage() {
  const { transactionId } = Route.useParams();
  const paymentQuery = useQuery({
    queryKey: ["subscription", "payment", transactionId],
    queryFn: () => subscription.payment(transactionId),
    enabled: USE_API,
    refetchInterval: (query) => (query.state.data?.status === "PENDING" ? 3000 : false),
  });
  const payment = paymentQuery.data;
  const succeeded = payment?.status === "SUCCEEDED";
  const failed = payment?.status === "FAILED";
  const cancelled = payment?.failure_reason === "checkout_cancelled";

  return (
    <>
      <PageHeader
        eyebrow="Billing"
        title="Payment status"
        sub="Payment confirmation is checked by CareerOS, not inferred from the checkout window."
      />
      <section className="max-w-2xl rounded-2xl border bg-card p-6 shadow-soft">
        {paymentQuery.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading transaction…</p>
        ) : paymentQuery.isError ? (
          <div role="alert" className="text-sm text-destructive">
            This payment could not be found for your account.
            <button className="ml-2 underline" onClick={() => paymentQuery.refetch()}>
              Retry
            </button>
          </div>
        ) : payment ? (
          <>
            <div className="flex items-start gap-3">
              {succeeded ? (
                <CheckCircle2 className="mt-0.5 size-6 text-success" />
              ) : failed ? (
                <XCircle className="mt-0.5 size-6 text-destructive" />
              ) : (
                <Clock3 className="mt-0.5 size-6 text-warning" />
              )}
              <div>
                <h2 className="font-semibold">
                  {succeeded
                    ? "Payment verified"
                    : failed
                      ? cancelled
                        ? "Checkout cancelled"
                        : "Payment not completed"
                      : "Payment confirmation pending"}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {succeeded
                    ? "CareerOS has confirmed this transaction and activated Premium."
                    : failed
                      ? cancelled
                        ? "No Premium access was activated. If you completed a payment before closing checkout, contact support with this transaction ID."
                        : "No Premium access was activated for this transaction."
                      : "We are waiting for confirmation from the payment provider. This page will refresh automatically."}
                </p>
              </div>
            </div>
            <dl className="mt-6 grid gap-3 border-t pt-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-muted-foreground">Amount</dt>
                <dd className="mt-1 font-medium">
                  {new Intl.NumberFormat("en-IN", {
                    style: "currency",
                    currency: payment.currency,
                    maximumFractionDigits: 0,
                  }).format(payment.amount_paise / 100)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Status</dt>
                <dd className="mt-1 font-medium capitalize">{payment.status.toLowerCase()}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Transaction</dt>
                <dd className="mt-1 break-all font-mono text-xs">{payment.id}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Date</dt>
                <dd className="mt-1 font-medium">
                  {new Date(payment.created_at).toLocaleString()}
                </dd>
              </div>
            </dl>
            <div className="mt-6 flex flex-wrap gap-2">
              <Button asChild>
                <Link to="/premium">Manage plan</Link>
              </Button>
              <Button variant="outline" asChild>
                <Link to="/settings">Settings</Link>
              </Button>
            </div>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            Payment status is unavailable in preview mode.
          </p>
        )}
      </section>
    </>
  );
}
