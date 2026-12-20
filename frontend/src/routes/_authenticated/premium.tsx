import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Crown, Loader2, ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { subscription, USE_API, type PaymentRecord } from "@/services/backend";
import {
  subscriptionPaymentsQuery,
  subscriptionPlansQuery,
  subscriptionStatusQuery,
} from "@/lib/subscription";

export const Route = createFileRoute("/_authenticated/premium")({
  head: () => ({
    meta: [
      { title: "Premium — CareerOS" },
      { name: "description", content: "Compare CareerOS plans and manage your subscription." },
    ],
  }),
  component: Premium,
});

type RazorpaySuccess = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};

type RazorpayOptions = {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  handler: (response: RazorpaySuccess) => void;
  modal: { ondismiss: () => void };
};

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => {
      open: () => void;
      on: (
        event: "payment.failed",
        callback: (response: { error?: { description?: string } }) => void,
      ) => void;
    };
  }
}

function loadRazorpay(): Promise<boolean> {
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

async function runCheckout(order: PaymentRecord & { key_id: string }): Promise<PaymentRecord> {
  const providerOrderId = order.provider_order_id;
  if (!providerOrderId) {
    throw new Error("The payment provider did not return a valid order.");
  }
  const available = await loadRazorpay();
  if (!available || !window.Razorpay) {
    await subscription.paymentFailed(order.id);
    throw new Error("Secure checkout could not be loaded. Please try again.");
  }

  return new Promise((resolve, reject) => {
    let finished = false;
    const checkout = new window.Razorpay!({
      key: order.key_id,
      amount: order.amount_paise,
      currency: order.currency,
      name: "CareerOS",
      description: "CareerOS Premium — one-time payment for one month",
      order_id: providerOrderId,
      handler: async (response) => {
        try {
          const verified = await subscription.verifyPayment({
            transaction_id: order.id,
            razorpay_order_id: response.razorpay_order_id,
            razorpay_payment_id: response.razorpay_payment_id,
            razorpay_signature: response.razorpay_signature,
          });
          finished = true;
          resolve(verified);
        } catch (error) {
          finished = true;
          reject(error);
        }
      },
      modal: {
        ondismiss: () => {
          if (!finished) {
            finished = true;
            void subscription.paymentFailed(order.id, "cancelled").then(
              () =>
                reject(
                  new Error(
                    "Checkout was cancelled. Premium was not activated; check payment history if you completed a payment.",
                  ),
                ),
              () =>
                reject(
                  new Error(
                    "Checkout was cancelled, but the payment status could not be refreshed.",
                  ),
                ),
            );
          }
        },
      },
    });
    checkout.on("payment.failed", (response) => {
      if (finished) return;
      finished = true;
      const message = response.error?.description || "Payment could not be completed.";
      void subscription.paymentFailed(order.id, "failed").then(
        () => reject(new Error(`Payment failed: ${message} Premium was not activated.`)),
        () =>
          reject(
            new Error(
              `Payment failed: ${message} The payment status could not be refreshed; please check your payment history.`,
            ),
          ),
      );
    });
    checkout.open();
  });
}

function priceLabel(amountPaise: number, currency: string) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(amountPaise / 100);
}

function Premium() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const statusQuery = useQuery({ ...subscriptionStatusQuery, enabled: USE_API });
  const plansQuery = useQuery({ ...subscriptionPlansQuery, enabled: USE_API });
  const paymentsQuery = useQuery({ ...subscriptionPaymentsQuery, enabled: USE_API });
  const checkout = useMutation({
    mutationFn: async () => {
      const order = await subscription.createOrder(crypto.randomUUID());
      return runCheckout(order);
    },
    onSuccess: async (payment) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["subscription", "status"] }),
        queryClient.invalidateQueries({ queryKey: ["subscription", "payments"] }),
      ]);
      toast.success("Payment verified. Premium is now active.");
      navigate({
        to: "/premium/payment-status/$transactionId",
        params: { transactionId: payment.id },
      });
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Checkout could not be completed."),
  });
  const status = statusQuery.data;
  const plans = plansQuery.data?.plans ?? [];
  const free = plans.find((plan) => plan.id === "FREE");
  const premium = plans.find((plan) => plan.id === "PREMIUM");

  return (
    <>
      <PageHeader
        eyebrow="Plans & billing"
        title="Choose the support you need"
        sub="Your plan, analysis usage, and payment history are managed securely by CareerOS."
      />

      {!USE_API && (
        <div className="mb-5 rounded-xl border border-warning/30 bg-warning/5 p-4 text-sm text-warning">
          Subscription management is available when CareerOS is connected to its FastAPI backend.
        </div>
      )}
      {statusQuery.isError && (
        <div
          role="alert"
          className="mb-5 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
        >
          Subscription status could not be loaded.{" "}
          <button className="font-medium underline" onClick={() => statusQuery.refetch()}>
            Retry
          </button>
        </div>
      )}
      {status && (
        <section
          className={`mb-6 max-w-4xl rounded-2xl border bg-card p-5 shadow-soft ${
            status.plan === "PREMIUM"
              ? "border-l-4 border-amber-300/80 border-l-amber-500 bg-gradient-to-r from-amber-50/90 via-card to-card dark:border-amber-400/40 dark:border-l-amber-400 dark:from-amber-400/10"
              : ""
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="eyebrow">Current plan</p>
              <h2 className="mt-1 flex items-center gap-2 text-xl font-semibold">
                {status.plan === "PREMIUM" && (
                  <Crown className="size-5 text-amber-500" aria-hidden="true" />
                )}
                {status.plan === "PREMIUM" ? "CareerOS Premium" : "CareerOS Free"}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Status: {status.subscription_status.toLowerCase()}
                {status.current_period_end &&
                  ` · Premium access through ${new Date(status.current_period_end).toLocaleDateString()}`}
              </p>
            </div>
            {status.plan === "PREMIUM" && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/70 bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800 dark:border-amber-400/30 dark:bg-amber-400/15 dark:text-amber-300">
                <Check className="size-3.5" aria-hidden="true" /> Active plan
              </span>
            )}
          </div>
          {status.plan === "FREE" && (
            <div className="mt-5 max-w-xl">
              <div className="mb-2 flex justify-between text-sm">
                <span>
                  {status.used_free_credits} of {status.total_free_credits} free analyses used
                </span>
                <span>{status.remaining_free_credits} remaining</span>
              </div>
              <Progress
                value={
                  status.total_free_credits
                    ? (status.used_free_credits * 100) / status.total_free_credits
                    : 100
                }
              />
            </div>
          )}
        </section>
      )}

      <div className="grid max-w-4xl items-stretch gap-4 md:grid-cols-2">
        <PlanCard
          title={free?.name ?? "Free"}
          price={free ? priceLabel(free.price_paise, free.currency) : "₹0"}
          current={status?.plan === "FREE"}
          features={
            free?.features ?? [
              "3 free resume analyses",
              "Resume editing and downloads",
              "Resume version history",
              "Job discovery and company insights",
              "General skill gap analysis",
              "Learning roadmap and resources",
              "Application tracking",
              "Interview scheduling and reminders",
            ]
          }
        />
        <section className="flex h-full flex-col rounded-2xl border border-amber-400/80 bg-gradient-to-br from-amber-50/80 via-card to-white p-6 shadow-[0_8px_28px_-16px_rgba(217,119,6,0.55)] dark:from-amber-400/10 dark:via-card dark:to-card">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
                CareerOS Premium
              </p>
              <h2 className="mt-1 font-display text-2xl font-bold">
                {premium ? priceLabel(premium.price_paise, premium.currency) : "—"}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                One-time payment · One month of access · No automatic renewal
              </p>
            </div>
            {status?.plan === "PREMIUM" ? (
              <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-amber-300/70 bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-800 dark:border-amber-400/30 dark:bg-amber-400/15 dark:text-amber-300">
                <Crown className="size-3.5" aria-hidden="true" /> Current plan
              </span>
            ) : null}
          </div>
          <ul className="mt-5 flex-1 space-y-3 text-sm">
            {(
              premium?.features ?? [
                "Everything in Free",
                "Unlimited AI resume analysis",
                "Job-specific skill gap analysis",
                "Personalized company compatibility",
              ]
            ).map((feature) => (
              <li key={feature} className="flex items-start gap-2">
                <Check className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />{" "}
                {feature}
              </li>
            ))}
          </ul>
          <Button
            className="mt-6 w-full bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-500 text-amber-950 shadow-[0_8px_18px_-8px_rgba(217,119,6,0.65)] hover:from-amber-600 hover:via-amber-500 hover:to-yellow-600 hover:text-amber-950"
            disabled={
              !USE_API ||
              !plansQuery.data?.checkout_available ||
              checkout.isPending ||
              plansQuery.isLoading
            }
            onClick={() => checkout.mutate()}
          >
            {checkout.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}
            {status?.plan === "PREMIUM" ? "Extend Premium by one month" : "Upgrade to Premium"}
          </Button>
          {USE_API && plansQuery.data && !plansQuery.data.checkout_available && (
            <p className="mt-2 text-xs text-muted-foreground">
              Online checkout is not configured yet. Contact your CareerOS administrator.
            </p>
          )}
          <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck className="size-3.5" /> Payments are verified by CareerOS before access is
            activated.
          </p>
        </section>
      </div>

      <section className="mt-7 max-w-4xl rounded-2xl border bg-card p-5 shadow-soft">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Payment history</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Verified transactions for this account.
            </p>
          </div>
          {paymentsQuery.isError && (
            <button
              className="text-sm text-primary underline"
              onClick={() => paymentsQuery.refetch()}
            >
              Retry
            </button>
          )}
        </div>
        {paymentsQuery.isLoading ? (
          <p className="mt-4 text-sm text-muted-foreground">Loading payments…</p>
        ) : paymentsQuery.isError ? (
          <p role="alert" className="mt-4 text-sm text-destructive">
            Payment history could not be loaded.
          </p>
        ) : paymentsQuery.data?.payments.length ? (
          <div className="mt-4 divide-y">
            {paymentsQuery.data.payments.map((payment) => (
              <Link
                key={payment.id}
                to="/premium/payment-status/$transactionId"
                params={{ transactionId: payment.id }}
                className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm hover:text-primary"
              >
                <span>
                  {new Date(payment.created_at).toLocaleDateString()} ·{" "}
                  {priceLabel(payment.amount_paise, payment.currency)}
                </span>
                <span className="capitalize">{payment.status.toLowerCase()}</span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="mt-4 text-sm text-muted-foreground">No payments yet.</p>
        )}
      </section>
    </>
  );
}

function PlanCard({
  title,
  price,
  current,
  features,
}: {
  title: string;
  price: string;
  current: boolean;
  features: string[];
}) {
  return (
    <section className="flex h-full flex-col rounded-2xl border bg-card p-6 shadow-soft">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs text-muted-foreground">CareerOS {title}</p>
          <h2 className="mt-1 font-display text-2xl font-bold">{price}</h2>
        </div>
        {current && (
          <span className="shrink-0 whitespace-nowrap rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
            Current plan
          </span>
        )}
      </div>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">Free forever</p>
      <ul className="mt-5 flex-1 space-y-3 text-sm">
        {features.map((feature) => (
          <li key={feature} className="flex items-start gap-2">
            <Check className="mt-0.5 size-4 shrink-0 text-primary" />
            {feature}
          </li>
        ))}
      </ul>
    </section>
  );
}
