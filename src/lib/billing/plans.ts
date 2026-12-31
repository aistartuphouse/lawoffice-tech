/*
 * The services people can hire. Prices, names and what is included live here
 * and nowhere else, so every page, the checkout and the account always agree.
 *
 * Where the wording comes from is recorded in docs/pricing-levels.md. Don't add
 * a benefit here until the firm has confirmed it.
 */

export type PlanId = "guided" | "attorney_assistance" | "full_representation";
/** Sold before the levels were corrected. Kept so nobody's terms change under them. */
export type LegacyPlanId = "assistance" | "representation" | "premier";

/** What someone agreed to. A copy is stored with every request and plan. */
export interface PlanTerms {
  planId: PlanId | LegacyPlanId;
  name: string;
  priceCents: number;
  summary: string;
  included: string[];
  notIncluded?: string;
}

export interface ServicePlan extends PlanTerms {
  id: PlanId | LegacyPlanId;
  level: 2 | 3 | 4;
  /** Whether attorneys do the work, once one has accepted the case. */
  attorney: boolean;
}

/** A plan on sale now. */
export interface CurrentPlan extends ServicePlan {
  id: PlanId;
}

/** Comes with every account. */
export const SELF_HELP = {
  level: 1,
  name: "AI Self-Help",
  price: "Free",
  included: [
    "Understand legal terminology",
    "Organize facts and documents",
    "Build timelines",
    "Summarize evidence",
    "Identify questions to investigate",
    "Generate working drafts",
    "Attorney-ready case summaries",
  ],
  note: "Legal information and self-help tools, not individualized legal advice.",
} as const;

const plan = <T extends Omit<ServicePlan, "planId">>(p: T) => ({ ...p, planId: p.id });

export const PLANS: CurrentPlan[] = [
  plan({
    id: "guided",
    level: 2,
    name: "Guided Support",
    priceCents: 29_500,
    attorney: false,
    summary: "Self-guided help from Steve through every step of preparing your case.",
    included: [
      "Case organization",
      "Document preparation assistance",
      "Litigation checklists",
      "Evidence organization",
      "AI workflow assistance",
      "Attorney-ready case packets",
    ],
    notIncluded: "No attorney reviews your case or advises you on this plan. Offered only where legally permissible.",
  }),
  plan({
    id: "attorney_assistance",
    level: 3,
    name: "Attorney Assistance",
    priceCents: 39_500,
    attorney: true,
    summary: "A licensed attorney helps with your case, within the scope you both agree in writing.",
    included: [
      "Document review",
      "Strategy consultation",
      "Legal advice",
      "Filing review",
      "Risk analysis",
      "Limited-scope representation",
    ],
    notIncluded:
      "Independent licensed attorneys, subject to jurisdiction, conflicts checks, engagement agreements, availability, professional rules, and attorney approval.",
  }),
  plan({
    id: "full_representation",
    level: 4,
    name: "Full Representation",
    priceCents: 49_500,
    attorney: true,
    summary: "For matters requiring substantially greater attorney involvement.",
    included: [
      "Business litigation",
      "Contract disputes",
      "Civil litigation",
      "Negotiation",
      "Strategic counsel",
      "Limited or full representation where offered",
    ],
    notIncluded:
      "Independent licensed attorneys, subject to jurisdiction, conflicts checks, engagement agreements, availability, professional rules, and attorney approval.",
  }),
];

/** No longer sold. The words are exactly what was shown when these were bought. */
export const LEGACY_PLANS: ServicePlan[] = [
  plan({
    id: "assistance",
    level: 2,
    name: "Attorney Assistance",
    priceCents: 29_500,
    attorney: true,
    summary: "An attorney reviews and guides your work while you stay in charge of your case.",
    included: [
      "Attorney review of your case and documents",
      "Case preparation guided by Steve",
      "Complaints and demand letters prepared where permitted",
    ],
    notIncluded: "The attorney does not contact or negotiate with the other side for you.",
  }),
  plan({
    id: "representation",
    level: 3,
    name: "Full Representation",
    priceCents: 39_500,
    attorney: true,
    summary: "An attorney represents you, as set out in your engagement agreement.",
    included: [
      "Everything in Attorney Assistance",
      "An attorney speaks and negotiates for you",
      "Court representation, and trial counsel where your agreement includes it",
    ],
  }),
  plan({
    id: "premier",
    level: 4,
    name: "Premier Representation",
    priceCents: 49_500,
    attorney: true,
    summary: "Our highest level of representation. Contact us to go over what it covers for your case.",
    included: ["Everything in Full Representation", "Scope confirmed with you before you pay"],
  }),
];

export const PRICING_NOTE =
  "Prices are per month. Services are offered only where legally permissible.";

export const RECURRING_TERMS =
  "Your plan renews every month and your payment method is charged each time until you cancel. You can cancel in Account Settings, and you keep access until the end of the month you paid for.";

/** Shown wherever a plan is chosen. The firm still has to approve this wording. */
export const ENGAGEMENT_NOTE =
  "Paying for a plan does not make anyone your attorney. An attorney first checks for conflicts of interest and decides whether to take the case. Representation begins only when you and the attorney have both signed a written engagement agreement, and that agreement sets out the work, the fees and how either side can end it.";

/* ---------- The level an account is on ---------- */

export type ServiceLevel = 1 | 2 | 3 | 4;

export const LEVELS: Array<{ level: ServiceLevel; name: string; summary: string }> = [
  { level: 1, name: SELF_HELP.name, summary: "Comes with every account, with no paid support." },
  ...PLANS.map(({ level, name, summary }) => ({ level, name, summary })),
];

export const asLevel = (value: unknown): ServiceLevel | undefined =>
  LEVELS.find((l) => l.level === value)?.level;

export interface AccountLevel {
  level: ServiceLevel;
  name: string;
  /** Set by an administrator, whatever is paid for. */
  given: boolean;
  /** What their payments cover. */
  paidLevel: ServiceLevel;
  paidName: string;
}

/** A level an administrator gave counts first, then the plan being paid for. */
export function accountLevel(
  sub: { planId?: string; status: string } | null | undefined,
  given?: ServiceLevel
): AccountLevel {
  const access = planAccess(sub);
  const paid = access.active && access.plan ? access.plan : { level: 1 as const, name: SELF_HELP.name };
  const chosen = LEVELS.find((l) => l.level === given);
  return {
    level: chosen?.level ?? paid.level,
    name: chosen?.name ?? paid.name,
    given: Boolean(chosen),
    paidLevel: paid.level,
    paidName: paid.name,
  };
}

/** A plan on sale. */
export function getPlan(id: unknown): CurrentPlan | undefined {
  return PLANS.find((p) => p.id === id);
}

/** Any plan someone may have, on sale or not. */
export function findPlan(id: unknown): ServicePlan | undefined {
  return getPlan(id) ?? LEGACY_PLANS.find((p) => p.id === id);
}

export const termsOf = ({ planId, name, priceCents, summary, included, notIncluded }: ServicePlan): PlanTerms => ({
  planId,
  name,
  priceCents,
  summary,
  included,
  notIncluded,
});

export function formatPlanPrice(p: Pick<PlanTerms, "priceCents">): string {
  return `$${p.priceCents / 100}`;
}

export interface PlanAccess {
  /** Whether the plan's benefits apply now. */
  active: boolean;
  /** Paid for, though the last payment failed and Stripe is still trying. */
  grace: boolean;
  plan?: ServicePlan;
  /** What they agreed to, even when it is no longer sold. */
  terms?: PlanTerms;
}

/**
 * The one check of what a plan gives. An attorney plan being active is never
 * enough by itself: the attorney still has to accept the case.
 */
export function planAccess(
  sub: { planId?: string; status: string; terms?: PlanTerms } | null | undefined
): PlanAccess {
  const found = findPlan(sub?.planId);
  const grace = sub?.status === "past_due";
  const active = Boolean(found && (sub?.status === "active" || sub?.status === "trialing" || grace));
  return { active, grace: active && grace, plan: found, terms: sub?.terms ?? (found && termsOf(found)) };
}
