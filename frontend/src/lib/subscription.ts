import { queryOptions } from "@tanstack/react-query";
import { retryTransientApiRequest } from "@/services/api";
import { subscription } from "@/services/backend";

export const subscriptionStatusQuery = queryOptions({
  queryKey: ["subscription", "status"],
  queryFn: subscription.status,
  retry: retryTransientApiRequest,
});

export const subscriptionPlansQuery = queryOptions({
  queryKey: ["subscription", "plans"],
  queryFn: subscription.plans,
});

export const subscriptionPaymentsQuery = queryOptions({
  queryKey: ["subscription", "payments"],
  queryFn: subscription.payments,
});
