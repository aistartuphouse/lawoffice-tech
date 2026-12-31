import { findDates, toEventDate } from "@/lib/evidence/dates";

export interface TimelineInput {
  title: string;
  description: string;
  /** YYYY, YYYY-MM or YYYY-MM-DD. */
  eventDate?: string;
  /** Kept when the date is only known roughly, such as "early 2004". */
  dateText?: string;
}

/** Reads a date as exactly as it was given. Never fills in a missing month or day. */
export function readEventDate(value: unknown): { eventDate?: string; dateText?: string } | null {
  const raw = typeof value === "string" ? value.trim().slice(0, 60) : "";
  if (!raw) return {};
  const found = findDates(raw);
  const date = found.length === 1 ? toEventDate(found[0]) : undefined;
  if (!date) return null;
  if (date.length === 10) {
    const real = new Date(`${date}T00:00:00Z`);
    return !Number.isNaN(real.getTime()) && real.toISOString().startsWith(date) ? { eventDate: date } : null;
  }
  return { eventDate: date, dateText: raw === date ? undefined : raw };
}

/** Checks what someone typed about an event. Returns a message if it can't be saved. */
export function readTimelineInput(
  body: Record<string, unknown>,
  dateRequired: boolean
): TimelineInput | { error: string } {
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const date = readEventDate(body.eventDate);
  if (!title) return { error: "Give the event a short title." };
  if (title.length > 160) return { error: "Keep the title under 160 characters." };
  if (description.length > 4000) {
    return { error: "Keep the description under 4,000 characters." };
  }
  if (!date) return { error: "Enter one date, such as 2004, March 2004 or March 5, 2004." };
  if (!date.eventDate && dateRequired) return { error: "Enter the date it happened, as exactly as you know it." };
  return { title, description, ...date };
}
