import { describe, expect, it } from "vitest";
import { buildCalendarIcs, sanitizeIcsFilename } from "@/lib/export/ics";

describe("Universal .ics Calendar Export", () => {
  it("generates RFC 5545 iCalendar output with CRLF, exclusive DTEND, escaping, and line folding", () => {
    const ics = buildCalendarIcs({
      calendarName: "Acme, LLC v. Vendor; Dispute",
      matterId: "matter-42",
      generatedAt: new Date("2026-12-23T12:00:00Z"),
      events: [
        {
          id: "dl-1",
          date: "2026-12-31",
          title: "File Response, Motion & Exhibits",
          description:
            "Includes Contract; Exhibit A.\nVerify all supporting invoices and delivery logs across multiple pages so nothing is omitted.",
          kind: "deadline",
          priority: "critical",
          completed: false,
        },
        {
          id: "dl-2",
          date: "2027-01-10",
          title: "Initial Cure Notice",
          kind: "notice",
          priority: "normal",
          completed: true,
        },
      ],
    });

    expect(ics.endsWith("\r\n")).toBe(true);
    expect(ics).toContain("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n");
    expect(ics).toContain("X-WR-CALNAME:Acme\\, LLC v. Vendor\\; Dispute\r\n");
    expect(ics).toContain("UID:matter-42-dl-1@lawoffice.tech\r\n");
    expect(ics).toContain("DTSTAMP:20261223T120000Z\r\n");
    // Dec 31 all-day event rolls cleanly to Jan 1 next year
    expect(ics).toContain("DTSTART;VALUE=DATE:20261231\r\n");
    expect(ics).toContain("DTEND;VALUE=DATE:20270101\r\n");
    expect(ics).toContain("SUMMARY:File Response\\, Motion & Exhibits\r\n");
    expect(ics).toContain("STATUS:CONFIRMED\r\n");
    expect(ics).toContain("STATUS:COMPLETED\r\n");

    // Verify every folded physical line respects the 75-octet RFC 5545 limit
    for (const line of ics.split("\r\n")) {
      expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(75);
    }
  });

  it("sanitizes matter titles into safe .ics filenames", () => {
    expect(sanitizeIcsFilename("Cascadia Cloud v. Apex (2026)")).toBe(
      "cascadia-cloud-v-apex-2026-calendar.ics"
    );
    expect(sanitizeIcsFilename("   ")).toBe("case-calendar.ics");
  });
});
