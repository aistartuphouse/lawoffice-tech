/*
 * The services people can hire. Prices, names and what is included live here
 * and nowhere else, so every page and the checkout always agree.
 */

export type PlanId = "assistance" | "representation" | "premier";

export interface ServicePlan {
  id: PlanId;
  level: 2 | 3 | 4;
  name: string;
  priceCents: number;
  summary: string;
  included: string[];
  notIncluded?: string;
}

export const PLANS: ServicePlan[] = [
  {
    id: "assistance",
    level: 2,
    name: "Attorney Assistance",
    priceCents: 29_500,
    summary: "An attorney reviews and guides your work while you stay in charge of your case.",
    included: [
      "Attorney review of your case and documents",
      "Case preparation guided by Steve",
      "Complaints and demand letters prepared where permitted",
    ],
    notIncluded:
      "The attorney does not contact or negotiate with the other side for you.",
  },
  {
    id: "representation",
    level: 3,
    name: "Full Representation",
    priceCents: 39_500,
    summary: "An attorney represents you, as set out in your engagement agreement.",
    included: [
      "Everything in Attorney Assistance",
      "An attorney speaks and negotiates for you",
      "Court representation, and trial counsel where your agreement includes it",
    ],
  },
  {
    id: "premier",
    level: 4,
    name: "Premier Representation",
    priceCents: 49_500,
    // Benefits beyond Full Representation have not been decided. Don't add any here
    // until they have been.
    summary:
      "Our highest level of representation. Contact us to go over what it covers for your case.",
    included: ["Everything in Full Representation", "Scope confirmed with you before you pay"],
  },
];

export const PRICING_NOTE =
  "Prices are per month. Services are offered only where legally permissible.";

export const RECURRING_TERMS =
  "Your plan renews every month and your payment method is charged each time until you cancel. You can cancel in Account Settings, and you keep access until the end of the month you paid for.";

export function getPlan(id: unknown): ServicePlan | undefined {
  return PLANS.find((p) => p.id === id);
}

export function formatPlanPrice(plan: ServicePlan): string {
  return `$${plan.priceCents / 100}`;
}
