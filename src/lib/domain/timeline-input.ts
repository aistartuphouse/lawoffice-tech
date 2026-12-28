import { isIsoDateString } from "./validation";

export interface TimelineInput {
  title: string;
  description: string;
  eventDate?: string;
}

/** Checks what someone typed about an event. Returns a message if it can't be saved. */
export function readTimelineInput(
  body: Record<string, unknown>,
  dateRequired: boolean
): TimelineInput | { error: string } {
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const eventDate = body.eventDate ? String(body.eventDate) : undefined;
  if (!title) return { error: "Give the event a short title." };
  if (title.length > 160) return { error: "Keep the title under 160 characters." };
  if (description.length > 4000) {
    return { error: "Keep the description under 4,000 characters." };
  }
  if (eventDate && (!isIsoDateString(eventDate) || Number.isNaN(Date.parse(eventDate)))) {
    return { error: "Choose a valid date." };
  }
  if (!eventDate && dateRequired) return { error: "Choose the date it happened." };
  return { title, description, eventDate };
}
