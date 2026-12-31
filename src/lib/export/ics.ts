export interface CalendarIcsEventInput {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  description?: string;
  kind?: string;
  priority?: "critical" | "high" | "normal";
  completed?: boolean;
  /** Nobody on the legal team has confirmed the date. */
  tentative?: boolean;
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

/** Fold a single iCalendar content line at <= 75 UTF-8 octets per RFC 5545 §3.1. */
function foldIcsLine(line: string): string {
  const bytes = Buffer.from(line, "utf8");
  if (bytes.length <= 75) return line;

  const chunks: string[] = [];
  let current = "";
  let currentBytes = 0;
  let limit = 75;

  for (const ch of line) {
    const chBytes = Buffer.byteLength(ch, "utf8");
    if (currentBytes + chBytes > limit && current.length > 0) {
      chunks.push(current);
      current = ` ${ch}`;
      currentBytes = 1 + chBytes;
      limit = 75;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks.join("\r\n");
}

function formatUtcTimestamp(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mm = String(date.getUTCMinutes()).padStart(2, "0");
  const ss = String(date.getUTCSeconds()).padStart(2, "0");
  return `${y}${m}${d}T${hh}${mm}${ss}Z`;
}

function addOneDayCompact(isoDate: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!m) return null;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1));
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}${mo}${d}`;
}

export function sanitizeIcsFilename(rawTitle: string): string {
  const slug = rawTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return `${slug || "case"}-calendar.ics`;
}

/**
 * Generates an RFC 5545 compliant iCalendar (.ics) file compatible with
 * Apple Calendar, Google Calendar, Microsoft Outlook, and other standard apps.
 */
export function buildCalendarIcs(input: {
  calendarName: string;
  matterId?: string;
  events: CalendarIcsEventInput[];
  generatedAt?: Date;
}): string {
  const stamp = formatUtcTimestamp(input.generatedAt || new Date());
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//lawoffice.tech//Case Calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(input.calendarName)}`,
  ];

  for (const ev of input.events) {
    const startCompact = ev.date.slice(0, 10).replace(/-/g, "");
    const endCompact = addOneDayCompact(ev.date);
    if (!/^\d{8}$/.test(startCompact) || !endCompact) continue;

    const uidBase = `${input.matterId ? `${input.matterId}-` : ""}${ev.id}`
      .replace(/[^a-zA-Z0-9._-]/g, "-")
      .slice(0, 120);

    const descParts: string[] = [];
    if (ev.kind) descParts.push(`Type: ${ev.kind}`);
    if (ev.priority) descParts.push(`Priority: ${ev.priority}`);
    if (ev.description?.trim()) descParts.push(ev.description.trim());

    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${uidBase}@lawoffice.tech`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART;VALUE=DATE:${startCompact}`);
    lines.push(`DTEND;VALUE=DATE:${endCompact}`);
    lines.push(`SUMMARY:${escapeIcsText(ev.title)}`);
    if (descParts.length > 0) {
      lines.push(`DESCRIPTION:${escapeIcsText(descParts.join("\n"))}`);
    }
    if (ev.kind) {
      lines.push(`CATEGORIES:${escapeIcsText(ev.kind.toUpperCase())}`);
    }
    lines.push(`STATUS:${ev.completed ? "COMPLETED" : ev.tentative ? "TENTATIVE" : "CONFIRMED"}`);
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return `${lines.map(foldIcsLine).join("\r\n")}\r\n`;
}
