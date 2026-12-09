import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Check, Loader2, ShieldCheck } from "lucide-react";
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
      description: "CareerOS Premium monthly plan",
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
            void subscription.paymentFailed(order.id).then(
              () => reject(new Error("Checkout was closed before payment completed.")),
              () =>
                reject(
                  new Error("Checkout was closed, but the payment status could not be refreshed."),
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
      void subscription.paymentFailed(order.id).then(
        () => reject(new Error(message)),
        () =>
          reject(
            new Error(
              `${message} The payment status could not be refreshed; please check your payment history.`,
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
  const [cancelConfirm, setCancelConfirm] = useState(false);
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
  const cancel = useMutation({
    mutationFn: subscription.cancel,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["subscription"] });
      setCancelConfirm(false);
      toast.success("Premium renewal cancelled. Your access remains active until the expiry date.");
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Subscription could not be cancelled."),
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
        <section className="mb-6 max-w-4xl rounded-2xl border bg-card p-5 shadow-soft">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="eyebrow">Current plan</p>
              <h2 className="mt-1 text-xl font-semibold">
                {status.plan === "PREMIUM" ? "CareerOS Premium" : "CareerOS Free"}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Status: {status.subscription_status.toLowerCase()}
                {status.current_period_end &&
                  ` · ${status.subscription_status === "CANCELLED" ? "Access through" : "Renews or expires"} ${new Date(status.current_period_end).toLocaleDateString()}`}
              </p>
            </div>
            {status.plan === "PREMIUM" && status.subscription_status === "ACTIVE" && (
              <Button
                variant="outline"
                disabled={cancel.isPending}
                onClick={() => setCancelConfirm(true)}
              >
                {cancel.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}
                Cancel renewal
              </Button>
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

      <div className="grid max-w-4xl gap-4 md:grid-cols-2">
        <PlanCard
          title={free?.name ?? "Free"}
          price="Free"
          current={status?.plan === "FREE"}
          features={
            free?.features ?? [
              "3 resume analyses",
              "Resume editing and downloads",
              "Resume history",
            ]
          }
        />
        <section className="rounded-2xl border border-primary/30 bg-card p-6 shadow-soft">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs text-primary">CareerOS Premium</p>
              <h2 className="mt-1 font-display text-2xl font-bold">
                {premium ? priceLabel(premium.price_paise, premium.currency) : "—"}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">per month, billed monthly</p>
            </div>
            {status?.plan === "PREMIUM" ? (
              <span className="rounded-full bg-success/10 px-2.5 py-1 text-xs font-medium text-success">
                Current plan
              </span>
            ) : null}
          </div>
          <ul className="mt-5 space-y-3 text-sm">
            {(
              premium?.features ?? [
                "Unlimited resume analysis",
                "Advanced ATS analysis",
                "AI resume content enhancement",
                "Job-specific resume optimization",
                "Detailed skill gap analysis",
              ]
            ).map((feature) => (
              <li key={feature} className="flex items-start gap-2">
                <Check className="mt-0.5 size-4 shrink-0 text-primary" /> {feature}
              </li>
            ))}
          </ul>
          <Button
            className="mt-6 w-full"
            disabled={
              !USE_API ||
              !plansQuery.data?.checkout_available ||
              checkout.isPending ||
              plansQuery.isLoading
            }
            onClick={() => checkout.mutate()}
          >
            {checkout.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}
            {status?.plan === "PREMIUM" ? "Renew Premium" : "Upgrade to Premium"}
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

      {cancelConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-title"
          className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl border bg-background p-6 shadow-lg">
            <h2 id="cancel-title" className="font-semibold">
              Cancel Premium renewal?
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Premium remains active until the current expiry date. No future renewal will be
              scheduled.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCancelConfirm(false)}>
                Keep plan
              </Button>
              <Button
                variant="destructive"
                disabled={cancel.isPending}
                onClick={() => cancel.mutate()}
              >
                Cancel renewal
              </Button>
            </div>
          </div>
        </div>
      )}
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
    <section className="rounded-2xl border bg-card p-6 shadow-soft">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs text-muted-foreground">CareerOS {title}</p>
          <h2 className="mt-1 font-display text-2xl font-bold">{price}</h2>
        </div>
        {current && (
          <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
            Current plan
          </span>
        )}
      </div>
      <ul className="mt-5 space-y-3 text-sm">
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
