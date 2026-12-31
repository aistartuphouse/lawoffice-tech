/**
 * Pure helpers that turn a workspace into what the case dashboard shows. Clients
 * see it, and so do attorneys, staff and admins ("counsel").
 *
 * Unless a function says it is for counsel, everything here is derived from
 * records the client is allowed to see. The attorney strategy plan (`matter.legalPlan`) is stripped from client responses
 * on purpose, so leverage and gaps come from the dispute elements, verified
 * facts and open inconsistencies instead.
 */
import type {
  ExtractedFact,
  Matter,
  MatterDeadline,
  MatterWorkspace,
  SourceQuoteAnchor,
} from "@/lib/domain/types";
import { knownValue } from "@/lib/domain/case-title";
import { daysTo } from "@/lib/domain/urgency";
import { describeEventDate, parseEventDate } from "@/lib/evidence/dates";

/** Who is reading the dashboard. It changes wording and tasks, never access. */
export type CaseAudience = "client" | "counsel";

/* ---------- Dates ---------- */

function parseIsoDay(iso: string): [number, number, number] | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Whole days from today to a YYYY-MM-DD date; negative when it has passed. */
export const daysUntil = (iso: string, now?: Date): number | null => daysTo(iso, now);

/** "Jan 8" for this year, "Jan 8, 2027" otherwise. "2004-03" reads "March 2004". */
export function formatDay(
  iso: string,
  options: { alwaysYear?: boolean; now?: Date } = {}
): string {
  const parts = parseIsoDay(iso);
  if (!parts) return parseEventDate(iso) ? describeEventDate(iso) : iso;
  const now = options.now ?? new Date();
  return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).toLocaleDateString(
    "en-US",
    {
      timeZone: "UTC",
      month: "short",
      day: "numeric",
      ...(options.alwaysYear || parts[0] !== now.getFullYear()
        ? { year: "numeric" }
        : {}),
    }
  );
}

/** "Updated today", "Updated yesterday" or "Updated March 10, 2026" from a timestamp. */
export function formatUpdated(timestamp: string, now: Date = new Date()): string {
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return "Update date unavailable";
  const startOfDay = (x: Date) =>
    Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
  const diff = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (diff === 0) return "Updated today";
  if (diff === 1) return "Updated yesterday";
  return `Updated ${d.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  })}`;
}

export function formatUsd(cents?: number): string | null {
  if (cents === undefined || cents === null) return null;
  const sign = cents < 0 ? "-" : "";
  return `${sign}$${(Math.abs(cents) / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export { knownValue };

export function caseSummaryText(matter: Matter): string {
  const written = matter.clientSummary.trim();
  if (written) return written;
  const opposing = knownValue(matter.opposingParty);
  const place = knownValue(matter.jurisdiction);
  return `${matter.disputeType || "Dispute"}${opposing ? ` with ${opposing}` : ""}${
    place ? ` in ${place}` : ""
  }.`;
}

/* ---------- Facts ---------- */

/** Facts a client should see: nothing rejected, and no unverified AI guesses. */
export function clientVisibleFacts(facts: ExtractedFact[]): ExtractedFact[] {
  return facts.filter(
    (f) =>
      f.verificationStatus !== "attorney_rejected" &&
      f.verificationStatus !== "unverified_inference"
  );
}

/** Counsel also sees findings that still need checking, but nothing they struck. */
export function counselVisibleFacts(facts: ExtractedFact[]): ExtractedFact[] {
  return facts.filter((f) => f.verificationStatus !== "attorney_rejected");
}

export function datedFacts(
  facts: ExtractedFact[],
  order: "asc" | "desc" = "asc"
): ExtractedFact[] {
  return facts
    .filter((f) => Boolean(f.eventDate))
    .sort((a, b) => {
      const cmp = (a.eventDate || "").localeCompare(b.eventDate || "");
      return order === "asc" ? cmp : -cmp;
    });
}

/* ---------- Case strength ---------- */

export interface CaseStrength {
  supported: number;
  partial: number;
  missing: number;
  total: number;
}

/**
 * How much of the dispute is backed by records, as counted from the assessed
 * elements. Returns null when nothing has been assessed: we never invent a score.
 */
export function getCaseStrength(ws: MatterWorkspace): CaseStrength | null {
  const total = ws.elements.length;
  if (total === 0) return null;
  const supported = ws.elements.filter((e) => e.status === "supported").length;
  const partial = ws.elements.filter(
    (e) => e.status === "partial_or_disputed"
  ).length;
  return {
    supported,
    partial,
    missing: total - supported - partial,
    total,
  };
}

/* ---------- Leverage ---------- */

export interface LeverageItem {
  key: string;
  title: string;
  detail: string;
  anchor?: SourceQuoteAnchor;
}

function elementTitle(label: string): string {
  return label.replace(/^\s*\d+[.)]\s*/, "").trim() || label;
}

function usableAnchor(fact?: ExtractedFact): SourceQuoteAnchor | undefined {
  return fact?.anchor && fact.anchor.matchConfidence !== "none"
    ? fact.anchor
    : undefined;
}

const LEVERAGE_CATEGORIES = new Set<ExtractedFact["category"]>([
  "contract_term",
  "signature",
  "notice",
  "payment",
  "damages",
]);

/**
 * Strongest supporting evidence. The assessed elements describe the claimant's
 * case, so a "supported" element only counts as leverage when the client is the
 * claimant. Everyone else sees confirmed, source-quoted records.
 */
export function getLeverage(ws: MatterWorkspace): LeverageItem[] {
  const facts = clientVisibleFacts(ws.facts);
  const factById = new Map(facts.map((f) => [f.id, f]));
  const items: LeverageItem[] = [];
  const usedFactIds = new Set<string>();

  if (ws.matter.clientRole?.role === "plaintiff") {
    for (const el of ws.elements) {
      if (el.status !== "supported") continue;
      const support = el.supportingFactIds
        .map((id) => factById.get(id))
        .filter((f): f is ExtractedFact => Boolean(f));
      const cited = support.find((f) => usableAnchor(f));
      if (cited) usedFactIds.add(cited.id);
      items.push({
        key: `element-${el.id}`,
        title: elementTitle(el.label),
        detail: el.summary,
        anchor: usableAnchor(cited),
      });
    }
  }

  const rank = (f: ExtractedFact) =>
    f.verificationStatus === "attorney_approved" ? 0 : 1;
  const confirmed = facts
    .filter(
      (f) =>
        !usedFactIds.has(f.id) &&
        LEVERAGE_CATEGORIES.has(f.category) &&
        (f.verificationStatus === "attorney_approved" ||
          (f.verificationStatus === "verified_quote" && usableAnchor(f)))
    )
    .sort((a, b) => rank(a) - rank(b));
  for (const f of confirmed) {
    items.push({
      key: `fact-${f.id}`,
      title: f.title,
      detail: f.summary,
      anchor: usableAnchor(f),
    });
  }
  return items;
}

/* ---------- Vulnerabilities ---------- */

export interface VulnerabilityItem {
  key: string;
  title: string;
  detail: string;
  severity: "critical" | "warning";
  /** Set when a passage shows the problem; otherwise the fix is uploading records. */
  anchor?: SourceQuoteAnchor;
  uploadLabel?: string;
  /** Counsel only: settled by reviewing the extracted findings. */
  needsReview?: boolean;
}

export function getVulnerabilities(
  ws: MatterWorkspace,
  audience: CaseAudience = "client"
): VulnerabilityItem[] {
  const forCounsel = audience === "counsel";
  const facts = clientVisibleFacts(ws.facts);
  const factById = new Map(facts.map((f) => [f.id, f]));
  const items: VulnerabilityItem[] = [];

  for (const c of ws.contradictions) {
    if (c.resolved || c.severity === "info") continue;
    items.push({
      key: `contradiction-${c.id}`,
      title: c.title,
      detail: c.description,
      severity: c.severity,
      anchor: c.relatedFactIds
        .map((id) => usableAnchor(factById.get(id)))
        .find(Boolean),
    });
  }

  // A gap in the claimant's proof is not a weakness for the party defending.
  if (ws.matter.clientRole?.role !== "defendant") {
    for (const el of ws.elements) {
      if (el.status === "supported") continue;
      const label = elementTitle(el.label);
      if (el.missingDetails.length === 0) {
        items.push({
          key: `element-${el.id}`,
          title: label,
          detail: el.summary,
          severity: "warning",
          uploadLabel: "Upload records",
        });
      }
      el.missingDetails.forEach((missing, idx) =>
        items.push({
          key: `element-${el.id}-${idx}`,
          title: missing,
          detail: `Would help support: ${label}.`,
          severity: "warning",
          uploadLabel: "Upload missing records",
        })
      );
    }
  }

  for (const d of ws.documents) {
    const unreadable =
      d.ingestionStatus === "corrupt_unreadable" ||
      d.ingestionStatus === "ocr_needed" ||
      d.ingestionStatus === "unsupported";
    if (!unreadable && !d.unreadablePages?.length) continue;
    items.push({
      key: `document-${d.id}`,
      title: `${d.filename} is hard to read`,
      detail: unreadable
        ? `We could not read this file, so nothing in it counts toward ${forCounsel ? "the" : "your"} case yet.`
        : `Page${d.unreadablePages!.length === 1 ? "" : "s"} ${d.unreadablePages!.join(", ")} could not be read.`,
      severity: "warning",
      uploadLabel: "Upload a clearer copy",
    });
  }

  const unbacked = facts.filter(
    (f) =>
      f.sourceType === "client_narrative" &&
      f.verificationStatus === "client_claim_unverified"
  ).length;
  if (unbacked > 0) {
    items.push({
      key: "unbacked-statements",
      title:
        unbacked === 1
          ? "1 statement has no supporting document"
          : `${unbacked} statements have no supporting document`,
      detail: forCounsel
        ? "The client said this at intake and no record backs it up yet."
        : "Emails, invoices or signed records that back up what you told us would help.",
      severity: "warning",
      uploadLabel: "Upload records",
    });
  }

  if (forCounsel) {
    const unmatched = ws.facts.filter(
      (f) =>
        f.verificationStatus === "unverified_inference" ||
        f.verificationStatus === "uncertain_scan_quote"
    ).length;
    if (unmatched > 0) {
      items.push({
        key: "unmatched-findings",
        title:
          unmatched === 1
            ? "1 AI finding is not confirmed by a quote"
            : `${unmatched} AI findings are not confirmed by a quote`,
        detail: "Check against the original, then approve or strike.",
        severity: "warning",
        needsReview: true,
      });
    }
  }

  return items.sort(
    (a, b) =>
      (a.severity === "critical" ? 0 : 1) - (b.severity === "critical" ? 0 : 1)
  );
}

/* ---------- Dates a client can change ---------- */

export function canClientEditDeadline(
  d: MatterDeadline,
  currentUserId: string
): boolean {
  const own = !d.createdByUserId || d.createdByUserId === currentUserId;
  return (
    own &&
    (d.entryType === "client_personal" ||
      (d.entryType === "client_suggestion" &&
        d.suggestionStatus === "pending_review"))
  );
}
