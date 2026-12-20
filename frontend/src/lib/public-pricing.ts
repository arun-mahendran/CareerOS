import type { SubscriptionPlan } from "@/services/backend";

export type PublicPricingPlan = {
  id: SubscriptionPlan["id"];
  name: string;
  description: string;
  priceLabel: string;
  intervalLabel: string | null;
  analysisLimit: number | null;
  features: readonly string[];
};

// Informational landing-page labels only. Checkout prices and entitlements remain server-owned.
export const PUBLIC_PRICING_PLANS: readonly PublicPricingPlan[] = [
  {
    id: "FREE",
    name: "Free",
    description: "Everything you need to get your career workspace started.",
    priceLabel: "\u20b90",
    intervalLabel: null,
    analysisLimit: 3,
    features: [
      "3 free resume analyses",
      "Resume editing and downloads",
      "Resume version history",
      "Job discovery and company insights",
      "General skill gap analysis",
      "Learning roadmap and resources",
      "Application tracking",
      "Interview scheduling and reminders",
    ],
  },
  {
    id: "PREMIUM",
    name: "Premium",
    description: "More depth and flexibility for every step of your next career move.",
    priceLabel: "\u20b999",
    intervalLabel: "One-time payment \u00b7 One month of access \u00b7 No automatic renewal",
    analysisLimit: null,
    features: [
      "Everything in Free",
      "Unlimited AI resume analysis",
      "Job-specific skill gap analysis",
      "Personalized company compatibility",
    ],
  },
];
