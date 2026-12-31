import crypto from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { polishText } from "@/lib/ai/style";
import { formatDay, type CaseAudience } from "@/lib/client/case-overview";
import {
  buildCaseSummary,
  buildKeyFacts,
  buildTimeline,
  currentDocuments,
  describeDocument,
  documentKindLabel,
} from "@/lib/client/case-story";
import type { ChatAttachment, ChatFileFormat, MatterChatMessage, MatterWorkspace } from "@/lib/domain/types";
import { buildDocxPackage, docxParagraph } from "@/lib/drafting/export";
import { buildCalendarIcs } from "@/lib/export/ics";
import {
  CONTENT_W,
  embedFonts,
  FlowWriter,
  INK,
  MARGIN_X,
  MUTED,
  sanitizeText,
  WARN,
  type Fonts,
} from "@/lib/export/pdf-layout";
import { markdownToText, parseInline, parseMarkdown, plainInline, type TextRun } from "@/lib/text/markdown";
import { LEGAL_PAPER } from "./file-request";

/*
 * Files Steve makes in a conversation. What he wrote is kept with the message
 * and the file is built from it on download, so there is nothing separate to
 * store, and clearing the conversation removes the file too.
 */

export const CHAT_FILE_TYPES: Record<ChatFileFormat, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  ics: "text/calendar; charset=utf-8",
};

export const MAX_CHAT_FILES = 3;
const MAX_CONTENT = 80_000;
const CREDIT = "Prepared by Steve, the LawOffice.tech AI assistant. Check it before you rely on it.";
export const DRAFT_LABEL = "DRAFT FOR ATTORNEY REVIEW";

function fileName(raw: string, format: ChatFileFormat): string {
  const base = raw
    .normalize("NFC")
    .replace(/\.(?:pdf|docx?|txt|csv|xlsx?|ics|md)$/i, "")
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 90)
    .trim();
  return `${base || "Document"}.${format}`;
}

/**
 * Whether what was written is a paper for a court or the other side. A summary
 * may mention a complaint; a letter that makes a demand is one, whatever its name.
 */
export function isLegalPaper(name: string, content: string): boolean {
  const opening = content.split("\n").filter((l) => l.trim()).slice(0, 2).join("\n").slice(0, 240);
  if (!/\b(?:summary|timeline|list|checklist|index|calendar|questions)\b/i.test(name) && LEGAL_PAPER.test(`${name}\n${opening}`)) {
    return true;
  }
  return (
    (/^\W*(?:dear|to whom|sent (?:by|via)|via (?:certified|email|courier))\b/im.test(content) ||
      /\b(?:hereby (?:demands?|notif\w+|gives? notice)|(?:plaintiff|petitioner)s? (?:alleges?|respectfully)|you are (?:hereby )?commanded)\b/i.test(content)) &&
    LEGAL_PAPER.test(content.slice(0, 1500))
  );
}

export function createChatFile(input: {
  name: string;
  format: ChatFileFormat;
  content: string;
}): ChatAttachment | null {
  const content = input.content.replace(/\r\n?/g, "\n").trim().slice(0, MAX_CONTENT);
  if (!content) return null;
  const legal =
    (input.format === "pdf" || input.format === "docx" || input.format === "txt") &&
    isLegalPaper(input.name, content);
  return {
    id: crypto.randomUUID(),
    name: fileName(input.name, input.format),
    format: input.format,
    content,
    draft: legal || undefined,
  };
}

/** What the browser gets: everything except the text the file is built from. */
export function withoutContent(message: MatterChatMessage): MatterChatMessage {
  if (!message.attachments) return message;
  return {
    ...message,
    attachments: message.attachments.map(({ content: _content, ...rest }) => rest),
  };
}

/* ---------- Files made straight from the case records ---------- */

/** Dates come from the case itself, never from what a model wrote. */
export function caseCalendar(ws: MatterWorkspace): string | null {
  const events = (ws.deadlines ?? [])
    .filter((d) => d.suggestionStatus !== "declined")
    .map((d) => ({
      id: d.id,
      title: d.basis && !d.basis.confirmed ? `${d.title} (not confirmed)` : d.title,
      date: d.dueDate,
      description: [d.description, d.basis?.source].filter(Boolean).join(" "),
      kind: d.kind,
      priority: d.priority,
      completed: d.completed,
    }));
  if (events.length === 0) return null;
  return buildCalendarIcs({ calendarName: ws.matter.title, matterId: ws.matter.id, events });
}

export type RecordKind = "summary" | "timeline" | "deadlines" | "files" | "facts";

const RECORD_TITLE: Record<RecordKind, string> = {
  summary: "Case Summary",
  timeline: "Case Timeline",
  deadlines: "Deadlines and Dates",
  files: "File List",
  facts: "Key Facts and Sources",
};

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const mdCell = (v: string) => v.replace(/\s*\n\s*/g, " ").replace(/\|/g, "/");

export function buildRecordFile(
  ws: MatterWorkspace,
  kind: RecordKind,
  format: ChatFileFormat,
  reader: { audience: CaseAudience; userId: string }
): ChatAttachment | null {
  const name = `${ws.matter.title} - ${RECORD_TITLE[kind]}`;
  if (format === "ics") {
    const content = caseCalendar(ws);
    return content ? createChatFile({ name: `${ws.matter.title} - Calendar`, format, content }) : null;
  }
  let header: string[] = [];
  let rows: string[][] = [];
  let body = "";
  if (kind === "timeline" || kind === "deadlines") {
    const items = buildTimeline(ws, reader).filter(
      (i) => kind === "timeline" || (i.kind !== "event" && i.kind !== "added")
    );
    header = ["Date", "Type", "What", "Source"];
    rows = items.map((i) => [
      formatDay(i.date, { alwaysYear: true }),
      i.completed ? `${i.label}, done` : i.label,
      i.title,
      i.anchor ? `${i.anchor.documentName}, page ${i.anchor.pageNumber}` : "",
    ]);
  } else if (kind === "files") {
    header = ["File", "Type", "Why it matters"];
    rows = currentDocuments(ws).map((d) => [
      d.filename,
      documentKindLabel(d),
      describeDocument(ws, d, reader.audience),
    ]);
  } else {
    const facts = buildKeyFacts(ws, reader.audience);
    header = ["Fact", "Source"];
    rows = facts.map((f) => [
      f.text,
      f.anchor ? `${f.anchor.documentName}, page ${f.anchor.pageNumber}` : (f.basis ?? ""),
    ]);
    if (kind === "summary" && format !== "csv") {
      body = buildCaseSummary(ws, reader.audience)
        .map((s) => `## ${s.heading}\n\n${s.lines.map((l) => `- ${l.replace(/\n+/g, " ")}`).join("\n")}`)
        .join("\n\n");
      if (rows.length) body += "\n\n## Key facts and sources\n";
    }
  }
  if (rows.length === 0 && !body) return null;
  if (format === "csv") {
    return createChatFile({ name, format, content: [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\n") });
  }
  const table = rows.length
    ? [header, header.map(() => "---"), ...rows].map((r) => `| ${r.map(mdCell).join(" | ")} |`).join("\n")
    : "";
  return createChatFile({
    name,
    format,
    content: polishText(`# ${mdCell(ws.matter.title)}\n\n${RECORD_TITLE[kind]}\n\n${body}\n${table}`),
  });
}

/* ---------- Turning what he wrote into bytes ---------- */

/** Stops a cell from running as a formula when the file is opened in Excel. */
const safeCsv = (csv: string) => csv.replace(/(^|,|\n)("?)([=+@]|-(?!\d))/g, "$1$2'$3");

export async function renderChatFile(file: ChatAttachment): Promise<Uint8Array> {
  const content = file.content ?? "";
  const title = file.name.replace(/\.\w+$/, "");
  switch (file.format) {
    case "pdf":
      return renderPdf(title, content, Boolean(file.draft));
    case "docx":
      return renderDocx(content, Boolean(file.draft));
    case "csv":
      // The mark at the start tells Excel the file is UTF-8.
      return Buffer.from(`\ufeff${safeCsv(content).replace(/\n/g, "\r\n")}\r\n`, "utf8");
    case "ics":
      return Buffer.from(`${content.replace(/\r?\n/g, "\r\n")}\r\n`, "utf8");
    default:
      return Buffer.from(
        `${file.draft ? `${DRAFT_LABEL}\n\n` : ""}${markdownToText(content)}\n\n${CREDIT}\n`,
        "utf8"
      );
  }
}

/** Text with bold and italic words, wrapped to the page. */
function drawRuns(
  w: FlowWriter,
  fonts: Fonts,
  runs: TextRun[],
  { size = 11, indent = 0, after = 7 } = {}
) {
  const lineHeight = size * 1.45;
  const width = CONTENT_W - indent;
  let line: Array<{ text: string; font: Fonts["body"]; x: number }> = [];
  let x = 0;
  const flush = () => {
    w.ensure(lineHeight);
    for (const part of line) {
      w.page.drawText(part.text, {
        x: MARGIN_X + indent + part.x,
        y: w.y - size,
        size,
        font: part.font,
        color: INK,
      });
    }
    w.y -= lineHeight;
    line = [];
    x = 0;
  };
  for (const run of runs) {
    const font = run.bold ? fonts.bodyBold : run.italic ? fonts.bodyItalic : fonts.body;
    const pieces = sanitizeText(font, run.text).split(/(\n| +)/);
    for (const piece of pieces) {
      if (!piece) continue;
      if (piece === "\n") {
        flush();
        continue;
      }
      if (/^ +$/.test(piece)) {
        if (x > 0) x += font.widthOfTextAtSize(" ", size);
        continue;
      }
      let word = piece;
      let wide = font.widthOfTextAtSize(word, size);
      if (x > 0 && x + wide > width) flush();
      while (wide > width) {
        let cut = word.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(word.slice(0, cut), size) > width) cut--;
        line.push({ text: word.slice(0, cut), font, x });
        flush();
        word = word.slice(cut);
        wide = font.widthOfTextAtSize(word, size);
      }
      line.push({ text: word, font, x });
      x += wide;
    }
  }
  if (line.length) flush();
  w.space(after);
}

/** Wider columns for longer text, with room left for the short ones. */
function columnShares(header: string[], rows: string[][]): number[] {
  const weight = header.map((h, i) =>
    Math.min(60, Math.max(10, h.length, ...rows.map((r) => Math.min(60, r[i].length))))
  );
  const total = weight.reduce((a, b) => a + b, 0);
  return weight.map((v) => v / total);
}

async function renderPdf(title: string, content: string, draft: boolean): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fonts = await embedFonts(doc);
  doc.setTitle(title);
  doc.setProducer("lawoffice.tech");
  doc.setCreator("lawoffice.tech");
  const w = new FlowWriter(doc, fonts);
  w.newPage();
  if (draft) w.text(DRAFT_LABEL, { font: fonts.sansBold, size: 9.5, color: WARN, align: "center", after: 10 });

  for (const block of parseMarkdown(content)) {
    if (block.type === "heading") {
      if (block.level === 1) {
        w.text(plainInline(block.text), { font: fonts.bodyBold, size: 17, after: 10 });
      } else {
        // A heading stays with the start of what follows it.
        w.ensure(64);
        w.space(5);
        w.text(plainInline(block.text), { font: fonts.bodyBold, size: block.level === 2 ? 13 : 11.5, after: 5 });
      }
    } else if (block.type === "paragraph") {
      drawRuns(w, fonts, parseInline(block.text));
    } else if (block.type === "item") {
      const indent = block.depth * 18;
      const marker = sanitizeText(fonts.body, block.marker);
      const hang = Math.max(16, fonts.body.widthOfTextAtSize(`${marker} `, 11) + 4);
      w.ensure(16);
      w.page.drawText(marker, { x: MARGIN_X + indent, y: w.y - 11, size: 11, font: fonts.body, color: INK });
      drawRuns(w, fonts, parseInline(block.text), { indent: indent + hang, after: 4 });
    } else if (block.type === "table") {
      w.space(4);
      const rows = block.rows.map((r) => r.map((c) => plainInline(c) || " "));
      w.table(block.header.map(plainInline), rows, columnShares(block.header, block.rows), 10);
    } else {
      w.space(4);
      w.rule();
      w.space(6);
    }
  }

  const pages = doc.getPages();
  pages.forEach((page, i) => {
    page.drawText(CREDIT, { x: MARGIN_X, y: 34, size: 8.5, font: fonts.sans, color: MUTED });
    const label = `Page ${i + 1} of ${pages.length}`;
    page.drawText(label, {
      x: MARGIN_X + CONTENT_W - fonts.sans.widthOfTextAtSize(label, 8.5),
      y: 34,
      size: 8.5,
      font: fonts.sans,
      color: MUTED,
    });
  });
  return doc.save();
}

function renderDocx(content: string, draft: boolean): Uint8Array {
  const parts: string[] = [];
  if (draft) parts.push(docxParagraph([{ text: DRAFT_LABEL, bold: true }], { center: true, sizeHalfPt: 20, spaceAfter: 200 }));
  for (const block of parseMarkdown(content)) {
    if (block.type === "heading") {
      parts.push(
        docxParagraph([{ text: plainInline(block.text), bold: true }], {
          sizeHalfPt: block.level === 1 ? 34 : block.level === 2 ? 27 : 24,
          spaceBefore: block.level === 1 ? 0 : 200,
          spaceAfter: 100,
          keepNext: true,
        })
      );
    } else if (block.type === "paragraph") {
      parts.push(docxParagraph(parseInline(block.text), { spaceAfter: 140 }));
    } else if (block.type === "item") {
      parts.push(
        docxParagraph([{ text: `${block.marker}\t` }, ...parseInline(block.text)], {
          spaceAfter: 70,
          indent: 400 + block.depth * 360,
          hanging: 400,
        })
      );
    } else if (block.type === "table") {
      const shares = columnShares(block.header, block.rows).map((s) => Math.round(s * 9360));
      const row = (cells: string[], bold: boolean) =>
        `<w:tr>${bold ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${cells
          .map(
            (c, i) =>
              `<w:tc><w:tcPr><w:tcW w:w="${shares[i]}" w:type="dxa"/></w:tcPr>${docxParagraph(
                bold ? [{ text: plainInline(c), bold }] : parseInline(c),
                { sizeHalfPt: 21, spaceAfter: 40 }
              )}</w:tc>`
          )
          .join("")}</w:tr>`;
      const edge = (side: string) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="BBBBBB"/>`;
      parts.push(
        `<w:tbl><w:tblPr><w:tblW w:w="9360" w:type="dxa"/><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"]
          .map(edge)
          .join("")}</w:tblBorders></w:tblPr><w:tblGrid>${shares
          .map((s) => `<w:gridCol w:w="${s}"/>`)
          .join("")}</w:tblGrid>${row(block.header, true)}${block.rows.map((r) => row(r, false)).join("")}</w:tbl>`,
        docxParagraph([{ text: "" }], { spaceAfter: 80 })
      );
    } else {
      parts.push(docxParagraph([{ text: "" }], { bottomBorder: true }));
    }
  }
  parts.push(docxParagraph([{ text: CREDIT, italic: true }], { sizeHalfPt: 18, spaceBefore: 300 }));
  return buildDocxPackage(parts.join("\n"));
}
