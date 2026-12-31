import type { MatterDeadline } from "./types";

/*
 * When a date may be called urgent or past due. A date qualifies only while it
 * is open and a person on the legal team stands behind it. A date the system
 * read from a file, one the client reported or suggested, and one that a record
 * suggests was already met are shown plainly as dates to check.
 */
export const URGENT_WITHIN_DAYS = 7;

/** The rule, in the words people see next to the label. */
export const URGENCY_RULE = `Urgent means open, confirmed by the legal team, and due within ${URGENT_WITHIN_DAYS} days.`;

export type DueStanding = "urgent" | "late";

/** Whole days from today to a full date, or null when the day isn't known. */
export function daysTo(date: string | undefined, now: Date = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date ?? "");
  if (!m) return null;
  return Math.round(
    (Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000
  );
}

export function deadlineStanding(
  d: Pick<MatterDeadline, "dueDate" | "completed" | "basis" | "entryType" | "suggestionStatus">,
  now: Date = new Date()
): DueStanding | undefined {
  if (d.completed || !d.basis?.confirmed || d.basis.maybeMet) return undefined;
  if (d.entryType === "client_personal" || d.suggestionStatus === "declined") return undefined;
  const days = daysTo(d.dueDate, now);
  if (days === null || days > URGENT_WITHIN_DAYS) return undefined;
  return days < 0 ? "late" : "urgent";
}
