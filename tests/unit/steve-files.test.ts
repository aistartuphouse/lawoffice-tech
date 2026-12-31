import { PDFDocument } from "pdf-lib";
import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import { buildCaseAlerts, buildClientAlerts } from "@/lib/attorney/alerts";
import { buildRecordFile, createChatFile, renderChatFile, withoutContent } from "@/lib/assistant/chat-files";
import { asksForFile, requestedFormat } from "@/lib/assistant/file-request";
import { sanitizeUserPreferences } from "@/lib/auth/preferences";
import type { MatterQueueItem, MatterWorkspace } from "@/lib/domain/types";
import { contentDisposition } from "@/lib/http";
import { addressProblem, formatAddress, parseAddress, readAddress } from "@/lib/text/address";
import { markdownToText, parseInline, parseMarkdown } from "@/lib/text/markdown";

const text = (bytes: Uint8Array) => Buffer.from(bytes).toString("utf8");

describe("asking Steve for a file", () => {
  it.each([
    ["Please draft me a complaint for this case", true],
    ["Are you able to send generated pdfs in this chat? please give me a sample pdf i can download", true],
    ["Send me the contract", true],
    ["Make a spreadsheet of the invoices", true],
    ["Write a case summary in Word", true],
    ["Give me a summary in other words", false],
    ["What does the contract require?", false],
    ["When did they send the letter?", false],
    ["What are my deadlines? Send them as a PDF.", true],
    ["How strong is my case?", false],
  ])("%s -> %s", (message, expected) => {
    expect(asksForFile(message)).toBe(expected);
  });

  it("uses the format that was asked for, and PDF otherwise", () => {
    expect(requestedFormat("write a letter in Word")).toBe("docx");
    expect(requestedFormat("make a spreadsheet")).toBe("csv");
    expect(requestedFormat("send my calendar")).toBe("ics");
    expect(requestedFormat("write a letter")).toBe("pdf");
  });
});

describe("markdown", () => {
  it("reads headings, lists, tables and emphasis, and drops empty marks", () => {
    const blocks = parseMarkdown("### DRAFT\n****\n**Parties**\n- One\n  2. Two\n| A | B |\n|---|---|\n| 1 | 2 |\nLast *word*");
    expect(blocks.map((b) => b.type)).toEqual(["heading", "paragraph", "item", "item", "table", "paragraph"]);
    expect(blocks[3]).toMatchObject({ marker: "2.", depth: 1 });
    expect(blocks[4]).toMatchObject({ header: ["A", "B"], rows: [["1", "2"]] });
    expect(parseInline("*Verified Facts:* **yes** 2 * 3 * 4")).toEqual([
      { text: "Verified Facts:", italic: true },
      { text: " " },
      { text: "yes", bold: true },
      { text: " 2 * 3 * 4" },
    ]);
    expect(markdownToText("# Title\n\n**Bold** text")).toBe("TITLE\n\nBold text");
  });
});

describe("files Steve makes", () => {
  const long = Array.from({ length: 160 }, (_, i) => `${i + 1}. The **parties** agreed to item ${i + 1}, “as written” → done.`).join("\n");

  it("builds a readable PDF over several pages, whatever is in the text", async () => {
    const file = createChatFile({ name: "Notes", format: "pdf", content: `# Notes\n\n${long}\n\n${"x".repeat(400)}\n\n| A | B |\n|--|--|\n| 漢字 | ok |` })!;
    const doc = await PDFDocument.load(await renderChatFile(file));
    expect(file.name).toBe("Notes.pdf");
    expect(doc.getTitle()).toBe("Notes");
    expect(doc.getPageCount()).toBeGreaterThan(3);
  });

  it("builds a Word file whose text is escaped", async () => {
    const file = createChatFile({ name: "Letter", format: "docx", content: "# A & B\n\nPay <b>now</b>\u0001 **today**" })!;
    const zip = Buffer.from(await renderChatFile(file));
    const at = zip.indexOf("word/document.xml");
    const start = at + "word/document.xml".length;
    const xml = zlib.inflateRawSync(zip.subarray(start, start + zip.readUInt32LE(at - 30 + 18))).toString("utf8");
    expect(xml).toContain("A &amp; B");
    expect(xml).toContain("&lt;b&gt;now&lt;/b&gt;");
    expect(xml).not.toContain("\u0001");
    expect(xml).toMatch(/<w:b\/>[^]*today/);
  });

  it("keeps spreadsheet cells from running as formulas", async () => {
    const file = createChatFile({ name: "x.xlsx", format: "csv", content: 'Item,Amount\n=HYPERLINK("x"),-50\n"@cmd",+1' })!;
    expect(file.name).toBe("x.csv");
    expect(text(await renderChatFile(file))).toBe(`\ufeffItem,Amount\r\n'=HYPERLINK("x"),-50\r\n"'@cmd",'+1\r\n`);
  });

  it("marks legal papers as drafts and cleans file names", async () => {
    const file = createChatFile({ name: "../../Demand Letter: Redwood?", format: "txt", content: "Pay now." })!;
    expect(file.draft).toBe(true);
    expect(file.name).toBe("Demand Letter Redwood.txt");
    expect(text(await renderChatFile(file))).toMatch(/^DRAFT FOR ATTORNEY REVIEW/);
    expect(createChatFile({ name: "x", format: "pdf", content: "  " })).toBeNull();
  });

  it("never sends the source text to the browser", () => {
    const file = createChatFile({ name: "Notes", format: "pdf", content: "secret" })!;
    const message = withoutContent({ id: "m", matterId: "c", userId: "u", role: "assistant", content: "Here", attachments: [file], createdAt: "" });
    expect(JSON.stringify(message)).not.toContain("secret");
    expect(message.attachments![0].name).toBe("Notes.pdf");
  });

  it("makes no empty calendar", () => {
    const ws = { matter: { id: "m", title: "Case" }, deadlines: [] } as unknown as MatterWorkspace;
    expect(buildRecordFile(ws, "deadlines", "ics", { audience: "client", userId: "u" })).toBeNull();
  });

  it("can't have its download header broken by a file name", () => {
    expect(contentDisposition("attachment", 'a"\r\nX: 1é.pdf')).toBe(
      `attachment; filename="a__X: 1_.pdf"; filename*=UTF-8''a%22%0D%0AX%3A%201%C3%A9.pdf`
    );
  });
});

describe("addresses", () => {
  const full = { line1: "500 Market St", line2: "Suite 4", city: "San Francisco", state: "CA", zip: "94105" };

  it("reads back what it writes", () => {
    expect(formatAddress(full)).toBe("500 Market St\nSuite 4\nSan Francisco, CA 94105");
    expect(parseAddress(formatAddress(full))).toEqual(full);
    expect(parseAddress(formatAddress({ ...full, line2: "" }))).toEqual({ ...full, line2: "" });
    expect(parseAddress(undefined)).toMatchObject({ line1: "", state: "" });
    expect(parseAddress("somewhere near the lake")).toBeNull();
  });

  it("asks for the part that is missing", () => {
    expect(addressProblem(full)).toBeNull();
    expect(addressProblem({ line1: "", line2: "", city: "", state: "", zip: "" })).toBeNull();
    expect(addressProblem({ ...full, line1: " " })).toMatch(/street/i);
    expect(addressProblem({ ...full, city: "" })).toMatch(/city/i);
    expect(addressProblem({ ...full, state: "ZZ" })).toMatch(/state/i);
    expect(addressProblem({ ...full, zip: "9410" })).toMatch(/ZIP/);
    expect(readAddress({ line1: "1 A St\nX", state: "ca", zip: 5 })).toEqual({ line1: "1 A St X", line2: "", city: "", state: "CA", zip: "" });
    expect(readAddress("text")).toBeNull();
  });
});

describe("alerts in Messages", () => {
  const item = (id: string, matter: object, clients: object[] = [{ id: "c" }]) =>
    ({ matter: { id, title: `Case ${id}`, stage: "attorney_review", urgency: "normal", conflictStatus: "clear", ...matter }, clients }) as unknown as MatterQueueItem;

  it("lists deadlines first, then conflicts, then cases with no client account", () => {
    const alerts = buildCaseAlerts([
      item("a", {}, []),
      item("b", { conflictStatus: "potential_conflict" }),
      item("c", { urgency: "critical_deadline" }),
      { ...item("d", {}), urgent: { date: "2027-01-04", title: "Answer due", source: "Confirmed by Lee Counsel", late: false } },
      item("e", { urgency: "critical_deadline", stage: "declined" }),
      item("f", {}),
    ]);
    expect(alerts.map((a) => `${a.level} ${a.matterId}`)).toEqual(["urgent d", "important c", "important b", "standard a"]);
    expect(alerts[0].detail).toBe("Jan 4, 2027: Answer due. Confirmed by Lee Counsel");
    // A date someone only reported is something to check, never "urgent".
    expect(alerts[1].title).toBe("Confirm a reported date");
    expect(new Set(alerts.map((a) => a.id)).size).toBe(4);
  });

  it("comes back when the deadline moves", () => {
    const at = (hardDeadlineDate: string) => buildCaseAlerts([item("a", { urgency: "critical_deadline", hardDeadlineDate })])[0].id;
    expect(at("2027-01-04")).not.toBe(at("2027-01-05"));
  });

  it("tells a client what waits for them, and nothing about a case in review", () => {
    const mine = (id: string, stage: string, pendingClarifications = 0, totalClarifications = 5) =>
      ({ matter: { id, title: `Case ${id}`, stage }, metrics: { pendingClarifications, totalClarifications } }) as unknown as MatterQueueItem;
    const alerts = buildClientAlerts([
      mine("a", "attorney_review"),
      mine("b", "accepted"),
      mine("c", "attorney_review", 5),
      mine("d", "client_clarification", 1),
      mine("e", "escalated_urgent"),
    ]);
    expect(alerts.map((a) => `${a.matterId} ${a.title}`)).toEqual([
      "c 5 questions for you",
      "d Waiting for Your Reply",
      "b Active Case",
      "e Priority Review",
    ]);
    expect(alerts[1].detail).toBe("1 question for you");
    // Answering one is not news. Being asked another is.
    const id = (left: number, asked: number) => buildClientAlerts([mine("c", "attorney_review", left, asked)])[0].id;
    expect(id(4, 5)).toBe(id(5, 5));
    expect(id(5, 6)).not.toBe(id(5, 5));
  });

  it("saves only ids", () => {
    expect(sanitizeUserPreferences({ seenAlerts: ["a", 1, "x".repeat(161)] })).toEqual({ seenAlerts: ["a"] });
  });
});
