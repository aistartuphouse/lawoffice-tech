import zlib from "node:zlib";
import { PDFDocument, rgb } from "pdf-lib";
import type {
  LegalDraft,
  LegalDraftExportFormat,
} from "@/lib/domain/types";
import { formatDate } from "@/lib/export/court-packets";
import {
  CONTENT_W,
  FlowWriter,
  INK,
  MARGIN_X,
  MUTED,
  PAGE_H,
  PAGE_W,
  RULE,
  drawCentered,
  embedFonts,
  sanitizeText,
  wrapText,
} from "@/lib/export/pdf-layout";
import type { TextRun } from "@/lib/text/markdown";
import { LEGAL_TASK_CATALOG, type LegalTaskSpec } from "./task-catalog";

function slug(text: string): string {
  return (
    text
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 60) || "Legal_Draft"
  );
}

export function draftFilename(
  draft: Pick<LegalDraft, "title" | "taskType">,
  format: LegalDraftExportFormat,
  matterTitle?: string
): string {
  const spec = LEGAL_TASK_CATALOG[draft.taskType];
  const prefix = matterTitle ? `${slug(matterTitle)}_` : "";
  return `${prefix}${slug(spec.shortLabel)}.${format}`;
}

function displayDate(isoOrText?: string): string {
  if (!isoOrText) return formatDate(new Date().toISOString());
  return /^\d{4}-\d{2}-\d{2}/.test(isoOrText)
    ? formatDate(isoOrText)
    : isoOrText;
}

/* ----------------------------------------------------- shared closing blocks */

interface ClosingBlock {
  heading?: string;
  lines: string[];
}

function buildClosingBlocks(
  draft: LegalDraft,
  spec: LegalTaskSpec
): ClosingBlock[] {
  const m = draft.metadata;
  const dateStr = displayDate(m.documentDate);
  const author = m.authorName || "[Attorney / Drafter Name]";
  const authorTitle = m.authorTitle || "Counsel of Record";
  const firm = m.firmOrOrg || "[Law Firm / Organization]";
  const plaintiff = m.captionPlaintiff || "[Plaintiff / Claimant]";
  const defendant = m.captionDefendant || "[Defendant / Respondent]";
  const blocks: ClosingBlock[] = [];

  if (draft.formatStyle === "letterhead") {
    blocks.push({
      lines: [
        "Sincerely,",
        "",
        "________________________________________",
        author,
        authorTitle,
        firm,
        ...(spec.taskType === "persuasive_demand_letter"
          ? ["", `Enclosures: Referenced Exhibits`, `cc: ${plaintiff} (Client)`]
          : []),
      ],
    });
    return blocks;
  }

  if (spec.includesDualSignatures) {
    blocks.push({
      heading: "EXECUTION",
      lines: [
        "IN WITNESS WHEREOF, the Parties have executed this Agreement as of the Effective Date written above.",
        "",
        `PARTY 1: ${plaintiff.toUpperCase()}`,
        "By: ____________________________________    Date: ________________",
        "Name: __________________________________",
        "Title: _________________________________",
        "",
        `PARTY 2: ${defendant.toUpperCase()}`,
        "By: ____________________________________    Date: ________________",
        "Name: __________________________________",
        "Title: _________________________________",
      ],
    });
    return blocks;
  }

  if (spec.includesWitnessAttestation) {
    blocks.push({
      heading: "EXECUTION BY TESTATOR",
      lines: [
        `IN TESTIMONY WHEREOF, I have hereunto set my hand and seal to this, my Last Will and Testament, on this ____ day of ________________, 20____.`,
        "",
        "________________________________________",
        `${plaintiff} (Testator)`,
      ],
    });
    blocks.push({
      heading: "ATTESTATION OF WITNESSES",
      lines: [
        `The foregoing instrument was signed, published, and declared by ${plaintiff} as their Last Will and Testament in our joint presence, and we, at their request and in their presence and in the presence of each other, have hereunto subscribed our names as attesting witnesses on the date written above.`,
        "",
        "Witness 1: _____________________________    Date: ________________",
        "Printed Name: __________________________",
        "Address: _______________________________",
        "",
        "Witness 2: _____________________________    Date: ________________",
        "Printed Name: __________________________",
        "Address: _______________________________",
      ],
    });
    blocks.push({
      heading: "SELF-PROVING NOTARIAL ACKNOWLEDGMENT",
      lines: [
        "STATE OF ________________________ )",
        "                                   ) ss.",
        "COUNTY OF _______________________ )",
        "",
        "Subscribed, sworn to, and acknowledged before me by the Testator and by the above-named witnesses on this ____ day of ________________, 20____.",
        "",
        "________________________________________",
        "Notary Public  |  My Commission Expires: ________________",
      ],
    });
    return blocks;
  }

  if (spec.includesJudicialSignature) {
    blocks.push({
      heading: "ORDER",
      lines: [
        "IT IS SO ORDERED.",
        "",
        "Dated: ________________________",
        "",
        "________________________________________",
        `JUDGE OF THE ${(m.courtName || "COURT").replace(/^\[|\]$/g, "").toUpperCase()}`,
      ],
    });
    blocks.push({
      lines: [
        `Submitted by: ${author}, ${authorTitle}`,
        firm,
        `Dated: ${dateStr}`,
      ],
    });
  } else if (draft.formatStyle === "court_filing") {
    blocks.push({
      lines: [
        `Dated: ${dateStr}`,
        "",
        "Respectfully submitted,",
        "",
        "________________________________________",
        author,
        `${authorTitle} | Bar No. [________]`,
        firm,
        `Attorney for ${plaintiff}`,
      ],
    });
  }

  if (spec.includesVerification) {
    blocks.push({
      heading: "VERIFICATION",
      lines: [
        "I declare under penalty of perjury under the laws of the governing jurisdiction that I have read the foregoing document and know the contents thereof, and that the same is true and correct of my own personal knowledge, except as to those matters stated upon information and belief, and as to those matters I believe them to be true.",
        "",
        "Executed on ________________________, at ________________________.",
        "",
        "________________________________________",
        "Signature of Declarant / Responding Party",
        "Printed Name & Title: __________________________________",
      ],
    });
  }

  if (spec.includesCertificateOfService) {
    blocks.push({
      heading: "CERTIFICATE OF SERVICE",
      lines: [
        `I hereby certify that on ${dateStr}, a true and correct copy of the foregoing ${draft.title} was served upon ${
          m.recipientName || defendant
        } (${m.recipientAddress || "counsel of record"}) via electronic filing / email / certified U.S. mail, postage prepaid.`,
        "",
        "________________________________________",
        author,
      ],
    });
  }

  return blocks;
}

/* ---------------------------------------------------------------- plain text */

export function buildDraftText(draft: LegalDraft): string {
  const spec = LEGAL_TASK_CATALOG[draft.taskType];
  const m = draft.metadata;
  const dateStr = displayDate(m.documentDate);
  const lines: string[] = [];

  if (draft.formatStyle === "court_filing") {
    lines.push((m.courtName || "[COURT NAME]").toUpperCase());
    lines.push("=".repeat(68));
    lines.push(`${m.captionPlaintiff || "[PLAINTIFF / CLAIMANT]"},`);
    lines.push(`        Plaintiff / Claimant,          ${m.caseNumber || "Case No. ____________"}`);
    lines.push("v.");
    lines.push(`${m.captionDefendant || "[DEFENDANT / RESPONDENT]"},`);
    lines.push("        Defendant / Respondent.");
    lines.push("=".repeat(68));
    lines.push("");
    lines.push(draft.title.toUpperCase());
    lines.push("");
  } else if (draft.formatStyle === "memo_header") {
    lines.push("MEMORANDUM");
    lines.push("=".repeat(68));
    lines.push(`TO:      ${m.judgeOrRecipient || "Supervising Attorney"}`);
    lines.push(`FROM:    ${m.authorName || "[Drafter / Counsel]"}`);
    lines.push(`DATE:    ${dateStr}`);
    lines.push(`RE:      ${draft.title}`);
    lines.push("=".repeat(68));
    lines.push("");
  } else if (draft.formatStyle === "letterhead") {
    if (m.firmOrOrg) lines.push(m.firmOrOrg.toUpperCase());
    if (m.authorName) lines.push(`${m.authorName}${m.authorTitle ? `, ${m.authorTitle}` : ""}`);
    lines.push("-".repeat(68));
    if (spec.confidentialBanner) {
      lines.push(spec.confidentialBanner);
      lines.push("");
    }
    lines.push(`Date: ${dateStr}`);
    if (m.deliveryMethod) lines.push(m.deliveryMethod);
    lines.push("");
    lines.push(m.recipientName || "[Recipient Name]");
    if (m.recipientAddress) lines.push(m.recipientAddress);
    lines.push("");
    lines.push(`RE: ${draft.title}`);
    lines.push("");
    lines.push(`Dear ${m.recipientName || "[Recipient]"}:`);
    lines.push("");
  } else {
    lines.push(draft.title.toUpperCase());
    lines.push("=".repeat(68));
    lines.push("");
  }

  for (const sec of draft.sections) {
    lines.push(sec.heading);
    lines.push("-".repeat(Math.min(68, sec.heading.length)));
    lines.push(sec.body);
    lines.push("");
  }

  for (const block of buildClosingBlocks(draft, spec)) {
    lines.push("");
    if (block.heading) {
      lines.push(block.heading);
      lines.push("-".repeat(Math.min(68, block.heading.length)));
    }
    lines.push(...block.lines);
  }

  return lines.join("\n").trim() + "\n";
}

/* ----------------------------------------------------------------------- PDF */

function drawCourtCaptionPdf(w: FlowWriter, draft: LegalDraft) {
  const { page, fonts } = w;
  const m = draft.metadata;
  const court = sanitizeText(fonts.bodyBold, (m.courtName || "[COURT NAME]").toUpperCase());
  drawCentered(page, fonts.bodyBold, court, 12, w.y);
  w.space(26);

  const topY = w.y;
  const midX = MARGIN_X + CONTENT_W * 0.56;
  const leftW = CONTENT_W * 0.52;
  const rightW = CONTENT_W * 0.4;

  const leftLines = [
    ...wrapText(fonts.bodyBold, `${m.captionPlaintiff || "[PLAINTIFF]"},`, 11, leftW),
    "        Plaintiff / Claimant,",
    "v.",
    ...wrapText(fonts.bodyBold, `${m.captionDefendant || "[DEFENDANT]"},`, 11, leftW),
    "        Defendant / Respondent.",
  ];
  let ly = topY;
  for (const line of leftLines) {
    page.drawText(line, { x: MARGIN_X, y: ly - 11, size: 11, font: fonts.body, color: INK });
    ly -= 15;
  }

  const rightLines = [
    ...wrapText(fonts.bodyBold, m.caseNumber || "Case No. ____________", 11, rightW),
    "",
    ...wrapText(fonts.bodyBold, draft.title.toUpperCase(), 10.5, rightW),
  ];
  let ry = topY;
  for (const line of rightLines) {
    if (line) {
      page.drawText(line, { x: midX + 12, y: ry - 11, size: 10.5, font: fonts.bodyBold, color: INK });
    }
    ry -= 15;
  }

  const bottomY = Math.min(ly, ry) - 6;
  page.drawLine({
    start: { x: midX, y: topY + 2 },
    end: { x: midX, y: bottomY },
    thickness: 0.75,
    color: INK,
  });
  page.drawLine({
    start: { x: MARGIN_X, y: bottomY },
    end: { x: midX, y: bottomY },
    thickness: 0.75,
    color: INK,
  });

  w.y = bottomY - 18;
  drawCentered(page, fonts.bodyBold, draft.title.toUpperCase(), 13, w.y);
  w.space(24);
  w.rule(INK);
  w.space(10);
}

function drawMemoHeaderPdf(w: FlowWriter, draft: LegalDraft) {
  const m = draft.metadata;
  drawCentered(w.page, w.fonts.bodyBold, "MEMORANDUM", 14, w.y);
  w.space(24);
  w.rule(INK);
  w.space(6);
  w.keyValues(
    [
      ["TO:", m.judgeOrRecipient || "Supervising Attorney"],
      ["FROM:", m.authorName || "[Drafter / Counsel]"],
      ["DATE:", displayDate(m.documentDate)],
      ["RE:", draft.title],
    ],
    72,
    11
  );
  w.rule(INK);
  w.space(10);
}

function drawLetterheadPdf(
  w: FlowWriter,
  draft: LegalDraft,
  spec: LegalTaskSpec
) {
  const m = draft.metadata;
  if (m.firmOrOrg) {
    drawCentered(w.page, w.fonts.bodyBold, m.firmOrOrg.toUpperCase(), 13, w.y);
    w.space(18);
  }
  if (m.authorName) {
    drawCentered(
      w.page,
      w.fonts.body,
      `${m.authorName}${m.authorTitle ? `, ${m.authorTitle}` : ""}`,
      10.5,
      w.y,
      MUTED
    );
    w.space(16);
  }
  w.rule(RULE);
  w.space(10);

  if (spec.confidentialBanner) {
    w.text(spec.confidentialBanner, {
      font: w.fonts.sansBold,
      size: 9.5,
      align: "center",
      after: 10,
    });
  }

  w.text(displayDate(m.documentDate), { size: 11, after: 4 });
  if (m.deliveryMethod) {
    w.text(m.deliveryMethod, { font: w.fonts.bodyBold, size: 10, after: 8 });
  }
  w.text(m.recipientName || "[Recipient Name]", { size: 11, after: 2 });
  if (m.recipientAddress) {
    w.text(m.recipientAddress, { size: 11, after: 10 });
  }
  w.text(`RE: ${draft.title}`, { font: w.fonts.bodyBold, size: 11, after: 12 });
  w.text(`Dear ${m.recipientName || "[Recipient]"}:`, { size: 11, after: 10 });
}

function drawInstrumentHeaderPdf(w: FlowWriter, draft: LegalDraft) {
  drawCentered(w.page, w.fonts.bodyBold, draft.title.toUpperCase(), 14, w.y);
  w.space(26);
  w.rule(INK);
  w.space(12);
}

export async function buildDraftPdf(draft: LegalDraft): Promise<Uint8Array> {
  const spec = LEGAL_TASK_CATALOG[draft.taskType];
  const doc = await PDFDocument.create();
  const fonts = await embedFonts(doc);
  doc.setTitle(draft.title);
  doc.setSubject(spec.label);
  doc.setProducer("lawoffice.tech");
  doc.setCreator("lawoffice.tech");

  const w = new FlowWriter(doc, fonts);
  w.newPage();

  if (draft.formatStyle === "court_filing") {
    drawCourtCaptionPdf(w, draft);
  } else if (draft.formatStyle === "memo_header") {
    drawMemoHeaderPdf(w, draft);
  } else if (draft.formatStyle === "letterhead") {
    drawLetterheadPdf(w, draft, spec);
  } else {
    drawInstrumentHeaderPdf(w, draft);
  }

  for (const sec of draft.sections) {
    w.ensure(46);
    w.text(sec.heading, {
      font: fonts.bodyBold,
      size: 11.5,
      after: 4,
    });
    for (const para of sec.body.split(/\n{2,}/)) {
      const trimmed = para.trim();
      if (!trimmed) continue;
      w.text(trimmed, {
        font: fonts.body,
        size: 11,
        lineHeight: 16,
        after: 7,
      });
    }
    w.space(4);
  }

  for (const block of buildClosingBlocks(draft, spec)) {
    w.ensure(block.lines.length * 15 + 32);
    w.space(8);
    if (block.heading) {
      w.rule(RULE);
      w.space(4);
      w.text(block.heading, { font: fonts.bodyBold, size: 11, after: 6 });
    }
    for (const line of block.lines) {
      if (!line) {
        w.space(10);
      } else {
        w.text(line, { font: fonts.body, size: 11, lineHeight: 15, after: 1 });
      }
    }
  }

  const pages = doc.getPages();
  const total = pages.length;
  pages.forEach((page, i) => {
    const label = sanitizeText(fonts.body, `${draft.title}  |  Page ${i + 1} of ${total}`);
    const labelW = fonts.body.widthOfTextAtSize(label, 9);
    page.drawLine({
      start: { x: MARGIN_X, y: 40 },
      end: { x: PAGE_W - MARGIN_X, y: 40 },
      thickness: 0.4,
      color: rgb(0.75, 0.77, 0.8),
    });
    page.drawText(label, {
      x: (PAGE_W - labelW) / 2,
      y: 26,
      size: 9,
      font: fonts.body,
      color: MUTED,
    });
  });

  return doc.save();
}

/* ---------------------------------------------------------------------- DOCX */

function xmlEsc(s: string): string {
  return s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

interface ParagraphOptions {
  center?: boolean;
  sizeHalfPt?: number;
  spaceAfter?: number;
  spaceBefore?: number;
  bottomBorder?: boolean;
  indent?: number;
  hanging?: number;
  /** Keeps a heading on the same page as what follows it. */
  keepNext?: boolean;
}

export function docxParagraph(runs: TextRun[], opts: ParagraphOptions = {}): string {
  const sz = opts.sizeHalfPt ?? 24; // 12pt
  // Word wants these in this order.
  const pPr = [
    opts.keepNext && "<w:keepNext/>",
    opts.bottomBorder &&
      `<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="111111"/></w:pBdr>`,
    `<w:spacing w:before="${opts.spaceBefore ?? 0}" w:after="${opts.spaceAfter ?? 120}" w:line="276" w:lineRule="auto"/>`,
    opts.indent !== undefined &&
      `<w:ind w:left="${opts.indent}" w:hanging="${opts.hanging ?? 0}"/>`,
    opts.center && `<w:jc w:val="center"/>`,
  ]
    .filter(Boolean)
    .join("");
  const body = runs
    .map((r) => {
      const rPr = `<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/>${
        r.bold ? "<w:b/>" : ""
      }${r.italic ? "<w:i/>" : ""}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr>`;
      const text = r.text
        .split(/(\n|\t)/)
        .map((part) =>
          part === "\n"
            ? "<w:br/>"
            : part === "\t"
              ? "<w:tab/>"
              : part && `<w:t xml:space="preserve">${xmlEsc(part)}</w:t>`
        )
        .join("");
      return `<w:r>${rPr}${text}</w:r>`;
    })
    .join("");
  return `<w:p><w:pPr>${pPr}</w:pPr>${body}</w:p>`;
}

const wPara = (text: string, { bold, ...opts }: ParagraphOptions & { bold?: boolean } = {}) =>
  docxParagraph([{ text, bold }], opts);

function buildCaptionTableXml(draft: LegalDraft): string {
  const m = draft.metadata;
  const leftParas = [
    wPara(`${m.captionPlaintiff || "[PLAINTIFF]"},`, { bold: true, spaceAfter: 40 }),
    wPara("        Plaintiff / Claimant,", { spaceAfter: 40 }),
    wPara("v.", { spaceAfter: 40 }),
    wPara(`${m.captionDefendant || "[DEFENDANT]"},`, { bold: true, spaceAfter: 40 }),
    wPara("        Defendant / Respondent.", { spaceAfter: 40 }),
  ].join("");
  const rightParas = [
    wPara(m.caseNumber || "Case No. ____________", { bold: true, spaceAfter: 80 }),
    wPara(draft.title.toUpperCase(), { bold: true, sizeHalfPt: 22, spaceAfter: 40 }),
  ].join("");

  return `<w:tbl>
    <w:tblPr>
      <w:tblW w:w="9360" w:type="dxa"/>
      <w:tblBorders>
        <w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/>
        <w:insideH w:val="none"/>
        <w:insideV w:val="single" w:sz="6" w:space="0" w:color="111111"/>
      </w:tblBorders>
    </w:tblPr>
    <w:tblGrid><w:gridCol w:w="5200"/><w:gridCol w:w="4160"/></w:tblGrid>
    <w:tr>
      <w:tc><w:tcPr><w:tcW w:w="5200" w:type="dxa"/><w:tcBorders><w:bottom w:val="single" w:sz="6" w:space="0" w:color="111111"/></w:tcBorders></w:tcPr>${leftParas}</w:tc>
      <w:tc><w:tcPr><w:tcW w:w="4160" w:type="dxa"/><w:tcMar><w:left w:w="180" w:type="dxa"/></w:tcMar></w:tcPr>${rightParas}</w:tc>
    </w:tr>
  </w:tbl>`;
}

// Standard CRC32 table for minimal OOXML ZIP generation (zero external deps).
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(entries: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const raw = Buffer.from(entry.data);
    const compressed = zlib.deflateRawSync(raw);
    const crc = crc32(raw);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    locals.push(local, compressed);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    centrals.push(central);
    offset += local.length + compressed.length;
  }

  const centralDir = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return new Uint8Array(Buffer.concat([...locals, centralDir, eocd]));
}

export function buildDraftDocx(draft: LegalDraft): Uint8Array {
  const spec = LEGAL_TASK_CATALOG[draft.taskType];
  const m = draft.metadata;
  const dateStr = displayDate(m.documentDate);
  const bodyParts: string[] = [];

  if (draft.formatStyle === "court_filing") {
    bodyParts.push(
      wPara((m.courtName || "[COURT NAME]").toUpperCase(), {
        bold: true,
        center: true,
        sizeHalfPt: 24,
        spaceAfter: 180,
      })
    );
    bodyParts.push(buildCaptionTableXml(draft));
    bodyParts.push(
      wPara(draft.title.toUpperCase(), {
        bold: true,
        center: true,
        sizeHalfPt: 26,
        spaceBefore: 240,
        spaceAfter: 200,
        bottomBorder: true,
      })
    );
  } else if (draft.formatStyle === "memo_header") {
    bodyParts.push(
      wPara("MEMORANDUM", {
        bold: true,
        center: true,
        sizeHalfPt: 28,
        spaceAfter: 180,
        bottomBorder: true,
      })
    );
    bodyParts.push(wPara(`TO:       ${m.judgeOrRecipient || "Supervising Attorney"}`, { bold: true, spaceAfter: 60 }));
    bodyParts.push(wPara(`FROM:     ${m.authorName || "[Drafter / Counsel]"}`, { spaceAfter: 60 }));
    bodyParts.push(wPara(`DATE:     ${dateStr}`, { spaceAfter: 60 }));
    bodyParts.push(wPara(`RE:       ${draft.title}`, { bold: true, spaceAfter: 180, bottomBorder: true }));
  } else if (draft.formatStyle === "letterhead") {
    if (m.firmOrOrg) {
      bodyParts.push(wPara(m.firmOrOrg.toUpperCase(), { bold: true, center: true, sizeHalfPt: 26, spaceAfter: 40 }));
    }
    if (m.authorName) {
      bodyParts.push(
        wPara(`${m.authorName}${m.authorTitle ? `, ${m.authorTitle}` : ""}`, {
          center: true,
          sizeHalfPt: 21,
          spaceAfter: 140,
          bottomBorder: true,
        })
      );
    }
    if (spec.confidentialBanner) {
      bodyParts.push(wPara(spec.confidentialBanner, { bold: true, center: true, sizeHalfPt: 20, spaceAfter: 160 }));
    }
    bodyParts.push(wPara(dateStr, { spaceAfter: 80 }));
    if (m.deliveryMethod) bodyParts.push(wPara(m.deliveryMethod, { bold: true, sizeHalfPt: 20, spaceAfter: 100 }));
    bodyParts.push(wPara(m.recipientName || "[Recipient Name]", { spaceAfter: 40 }));
    if (m.recipientAddress) bodyParts.push(wPara(m.recipientAddress, { spaceAfter: 140 }));
    bodyParts.push(wPara(`RE: ${draft.title}`, { bold: true, spaceAfter: 160 }));
    bodyParts.push(wPara(`Dear ${m.recipientName || "[Recipient]"}:`, { spaceAfter: 140 }));
  } else {
    bodyParts.push(
      wPara(draft.title.toUpperCase(), {
        bold: true,
        center: true,
        sizeHalfPt: 28,
        spaceAfter: 200,
        bottomBorder: true,
      })
    );
  }

  for (const sec of draft.sections) {
    bodyParts.push(
      wPara(sec.heading, {
        bold: true,
        sizeHalfPt: 24,
        spaceBefore: 160,
        spaceAfter: 80,
      })
    );
    for (const para of sec.body.split(/\n{2,}/)) {
      const trimmed = para.trim();
      if (trimmed) {
        bodyParts.push(wPara(trimmed, { sizeHalfPt: 24, spaceAfter: 120 }));
      }
    }
  }

  for (const block of buildClosingBlocks(draft, spec)) {
    if (block.heading) {
      bodyParts.push(
        wPara(block.heading, {
          bold: true,
          sizeHalfPt: 24,
          spaceBefore: 240,
          spaceAfter: 100,
          bottomBorder: true,
        })
      );
    }
    for (const line of block.lines) {
      bodyParts.push(wPara(line || " ", { sizeHalfPt: 24, spaceAfter: 40 }));
    }
  }

  return buildDocxPackage(bodyParts.join("\n"));
}

/** Wraps paragraphs and tables into a complete Word file. */
export function buildDocxPackage(bodyXml: string): Uint8Array {
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:rPr>
      <w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/>
      <w:sz w:val="24"/>
      <w:szCs w:val="24"/>
    </w:rPr>
  </w:style>
</w:styles>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyXml}
    <w:sectPr>
      <w:pgSz w:w="12240" w:h="15840"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const enc = (s: string) => Buffer.from(s, "utf8");
  return buildZip([
    { name: "[Content_Types].xml", data: enc(contentTypes) },
    { name: "_rels/.rels", data: enc(rootRels) },
    { name: "word/_rels/document.xml.rels", data: enc(docRels) },
    { name: "word/styles.xml", data: enc(stylesXml) },
    { name: "word/document.xml", data: enc(documentXml) },
  ]);
}
