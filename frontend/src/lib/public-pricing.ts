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
      "3 resume analyses",
      "Resume editing and downloads",
      "Resume history",
      "General Role Skill Gap Analysis",
    ],
  },
  {
    id: "PREMIUM",
    name: "Premium",
    description: "More depth and flexibility for every step of your next career move.",
    priceLabel: "\u20b999",
    intervalLabel: "One month of access\nOne-time payment \u00b7 No auto-renewal",
    analysisLimit: null,
    features: [
      "Unlimited resume analysis",
      "Advanced ATS analysis",
      "AI resume content enhancement",
      "Job-specific resume optimization",
      "Premium Job-Specific Skill Gap Analysis",
    ],
  },
];
