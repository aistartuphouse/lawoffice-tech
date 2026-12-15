import {
  PDFDocument,
  PDFName,
  PDFNull,
  PDFNumber,
  rgb,
  type PDFEmbeddedPage,
  type PDFImage,
  type PDFPage,
} from "pdf-lib";
import type {
  DocumentPage,
  ExtractedFact,
  MatterWorkspace,
  UploadedDocument,
  UserRole,
  VerificationStatus,
} from "@/lib/domain/types";
import { documentStatusLabel } from "@/lib/domain/document-status";
import {
  CLIENT_ROLE_LABELS,
  CLIENT_ROLE_SOURCE_LABELS,
} from "@/lib/domain/client-role-labels";
import {
  ACCENT,
  FlowWriter,
  INK,
  MARGIN_X,
  MUTED,
  PAGE_H,
  PAGE_W,
  WARN,
  drawCentered,
  embedFonts,
  sanitizeText,
  wrapText,
  type Fonts,
} from "./pdf-layout";

export type PacketKind = "intake" | "binder";

export const PACKET_LABELS: Record<PacketKind, string> = {
  intake: "Client Intake Packet",
  binder: "Courtroom / Small Claims Binder",
};

export interface PacketOptions {
  kind: PacketKind;
  preparedBy?: { name: string; role: UserRole };
  now?: Date;
  /**
   * Returns the bytes of a document's archived original, or null when it is not
   * available. Kept injectable so the builder never touches the file system itself.
   */
  readOriginal?: (
    doc: UploadedDocument
  ) => Uint8Array | null | Promise<Uint8Array | null>;
}

/* ----------------------------------------------------------------- helpers */

export function formatUsd(cents?: number | null): string {
  if (cents === undefined || cents === null) return "—";
  const sign = cents < 0 ? "-" : "";
  return `${sign}$${(Math.abs(cents) / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Formats an ISO date without letting the server's time zone shift the day. */
export function formatDate(iso?: string | null): string {
  if (!iso) return "Undated";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${month} ${Number(m[3])}, ${m[1]}` : iso;
}

/** Exhibit labels the way courts mark them: A..Z, then AA, AB, ... */
export function exhibitLetter(index: number): string {
  let n = index;
  let s = "";
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

const KIND_ORDER: Record<UploadedDocument["docKind"], number> = {
  contract: 0,
  demand_notice: 1,
  correspondence: 2,
  invoice_ledger: 3,
  evidence_image: 4,
  other: 5,
};

const KIND_LABELS: Record<UploadedDocument["docKind"], string> = {
  contract: "Contract / agreement",
  demand_notice: "Demand or notice",
  correspondence: "Correspondence",
  invoice_ledger: "Invoice / ledger",
  evidence_image: "Photo / image",
  other: "Other record",
};

/**
 * Documents that go into the binder as exhibits, in the order they are lettered:
 * contracts first, then notices, correspondence, money records, photos. Exact
 * duplicates are left out; they would only repeat an exhibit.
 */
export function selectExhibits(documents: UploadedDocument[]): Array<{
  label: string;
  doc: UploadedDocument;
}> {
  return documents
    .filter((d) => d.ingestionStatus !== "duplicate")
    .slice()
    .sort(
      (a, b) =>
        KIND_ORDER[a.docKind] - KIND_ORDER[b.docKind] ||
        (a.relativePath || a.filename).localeCompare(b.relativePath || b.filename)
    )
    .map((doc, i) => ({ label: exhibitLetter(i), doc }));
}

/** Facts fit to put in front of a judge: document-backed or attorney-approved. */
const COURT_READY: VerificationStatus[] = [
  "verified_quote",
  "attorney_approved",
  "uncertain_scan_quote",
];

const STATUS_LABELS: Record<VerificationStatus, string> = {
  verified_quote: "Verified quote",
  attorney_approved: "Attorney approved",
  client_claim_unverified: "Client claim (unverified)",
  unverified_inference: "AI inference (no quote match)",
  uncertain_scan_quote: "Uncertain scan - check original",
  needs_client_clarification: "Needs client clarification",
  attorney_rejected: "Rejected",
};

const ELEMENT_STATUS_LABELS = {
  supported: "Supported by evidence",
  partial_or_disputed: "Partly supported or disputed",
  missing_evidence: "Missing evidence",
} as const;

export function sortFactsChronologically(facts: ExtractedFact[]): ExtractedFact[] {
  return facts.slice().sort((a, b) => {
    if (a.eventDate && b.eventDate) return a.eventDate.localeCompare(b.eventDate);
    if (a.eventDate) return -1;
    if (b.eventDate) return 1;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

function citation(f: ExtractedFact, exhibitByDoc: Map<string, string>): string {
  if (f.anchor) {
    const ex = exhibitByDoc.get(f.anchor.documentId);
    return ex
      ? `Ex. ${ex}, p. ${f.anchor.pageNumber}`
      : `${f.anchor.documentName}, p. ${f.anchor.pageNumber}`;
  }
  if (f.sourceType === "client_narrative") return "Testimony";
  return "No document cited";
}

function slug(text: string): string {
  return text.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "Matter";
}

export function packetFilename(kind: PacketKind, matterTitle: string): string {
  return `${slug(matterTitle)}_${kind === "intake" ? "Intake_Packet" : "Court_Binder"}.pdf`;
}

/* ------------------------------------------------------- table of contents */

interface TocEntry {
  title: string;
  pageIndex: number;
  indent?: boolean;
}

const TOC_LINES_PER_PAGE = 33;

function reserveTocPages(w: FlowWriter, entryCount: number): number[] {
  const pages = Math.max(1, Math.ceil((entryCount + 2) / TOC_LINES_PER_PAGE));
  const indices: number[] = [];
  for (let i = 0; i < pages; i++) indices.push(w.newPage());
  return indices;
}

function addTocLinkAnnotation(
  doc: PDFDocument,
  tocPage: PDFPage,
  targetPage: PDFPage | undefined,
  rect: [number, number, number, number]
) {
  if (!targetPage) return;
  const dest = doc.context.obj([
    targetPage.ref,
    PDFName.of("XYZ"),
    PDFNull,
    PDFNumber.of(PAGE_H),
    PDFNull,
  ]);
  const annot = doc.context.obj({
    Type: "Annot",
    Subtype: "Link",
    Rect: rect,
    Border: [0, 0, 0],
    Dest: dest,
  });
  tocPage.node.addAnnot(doc.context.register(annot));
}

function drawToc(doc: PDFDocument, fonts: Fonts, pageIndices: number[], entries: TocEntry[]) {
  const pages = doc.getPages();
  let slot = 0;
  let y = 0;
  let page: PDFPage | null = null;
  const nextPage = (first: boolean) => {
    page = pages[pageIndices[slot++]];
    y = PAGE_H - 64;
    if (first) {
      page.drawText("TABLE OF CONTENTS", { x: MARGIN_X, y: y - 15, size: 15, font: fonts.sansBold, color: ACCENT });
      page.drawText("Click any entry below to jump directly to that section.", {
        x: MARGIN_X,
        y: y - 30,
        size: 9,
        font: fonts.bodyItalic,
        color: MUTED,
      });
      y -= 48;
    }
  };
  nextPage(true);
  entries.forEach((e, i) => {
    if (i > 0 && i % TOC_LINES_PER_PAGE === 0 && slot < pageIndices.length) nextPage(false);
    const p = page as unknown as PDFPage;
    const font = e.indent ? fonts.body : fonts.bodyBold;
    const x = MARGIN_X + (e.indent ? 18 : 0);
    const pageLabel = String(e.pageIndex + 1);
    const pnW = fonts.body.widthOfTextAtSize(pageLabel, 11);
    const maxTitleW = PAGE_W - MARGIN_X - x - pnW - 30;
    const title = wrapText(font, e.title, 11, maxTitleW)[0];
    p.drawText(title, { x, y: y - 11, size: 11, font, color: ACCENT });
    const titleEnd = x + font.widthOfTextAtSize(title, 11) + 4;
    const dotsEnd = PAGE_W - MARGIN_X - pnW - 4;
    if (dotsEnd > titleEnd) {
      const dot = ". ";
      const n = Math.floor((dotsEnd - titleEnd) / fonts.body.widthOfTextAtSize(dot, 11));
      p.drawText(dot.repeat(Math.max(0, n)), { x: titleEnd, y: y - 11, size: 11, font: fonts.body, color: MUTED });
    }
    p.drawText(pageLabel, { x: PAGE_W - MARGIN_X - pnW, y: y - 11, size: 11, font: fonts.body, color: ACCENT });
    addTocLinkAnnotation(doc, p, pages[e.pageIndex], [
      MARGIN_X - 4,
      y - 14,
      PAGE_W - MARGIN_X + 4,
      y + 2,
    ]);
    y -= 18;
  });
}

/* --------------------------------------------------------- page decoration */

interface PageMark {
  section: string;
  exhibit?: { label: string; page: number };
}

function stampFooters(doc: PDFDocument, fonts: Fonts, marks: Map<number, PageMark>, caseLine: string) {
  const pages = doc.getPages();
  const total = pages.length;
  pages.forEach((page, i) => {
    if (i === 0) return; // cover
    const { width } = page.getSize();
    const mark = marks.get(i);
    const size = 8;
    const left = sanitizeText(fonts.sans, `${caseLine}${mark ? `  |  ${mark.section}` : ""}`);
    const leftFit = wrapText(fonts.sans, left, size, width - MARGIN_X * 2 - 90)[0];
    const right = `Page ${i + 1} of ${total}`;
    page.drawText(leftFit, { x: 36, y: 14, size, font: fonts.sans, color: MUTED });
    page.drawText(right, {
      x: width - 36 - fonts.sans.widthOfTextAtSize(right, size),
      y: 14,
      size,
      font: fonts.sans,
      color: MUTED,
    });
    if (mark?.exhibit) {
      const label = `EXHIBIT ${mark.exhibit.label}-${mark.exhibit.page}`;
      const lw = fonts.sansBold.widthOfTextAtSize(label, 10);
      const { height } = page.getSize();
      page.drawRectangle({
        x: width - lw - 44,
        y: height - 34,
        width: lw + 16,
        height: 20,
        color: rgb(1, 1, 1),
        borderColor: ACCENT,
        borderWidth: 1,
      });
      page.drawText(label, { x: width - lw - 36, y: height - 28, size: 10, font: fonts.sansBold, color: ACCENT });
    }
  });
}

/* ------------------------------------------------------------------ cover */

function drawCover(
  w: FlowWriter,
  ws: MatterWorkspace,
  kind: PacketKind,
  opts: PacketOptions,
  now: Date
) {
  const { matter } = ws;
  const { fonts } = w;
  const page = w.doc.getPage(w.newPage());
  const today = formatDate(now.toISOString());

  page.drawRectangle({ x: 0, y: PAGE_H - 10, width: PAGE_W, height: 10, color: ACCENT });

  if (kind === "binder") {
    drawCentered(page, fonts.sansBold, "COURTROOM / SMALL CLAIMS BINDER", 11, PAGE_H - 90, MUTED);
    drawCentered(page, fonts.bodyBold, matter.title, 22, PAGE_H - 140);

    // Caption block with the blanks a court clerk will ask for.
    let y = PAGE_H - 250;
    const line = (label: string, value?: string) => {
      page.drawText(sanitizeText(fonts.sansBold, label), { x: MARGIN_X + 20, y, size: 10, font: fonts.sansBold, color: MUTED });
      if (value) {
        page.drawText(wrapText(fonts.body, value, 12, 300)[0], { x: MARGIN_X + 170, y, size: 12, font: fonts.body, color: INK });
      } else {
        page.drawLine({ start: { x: MARGIN_X + 170, y: y - 2 }, end: { x: PAGE_W - MARGIN_X - 20, y: y - 2 }, thickness: 0.6, color: MUTED });
      }
      y -= 30;
    };
    line("Court");
    line("Case number");
    line("Hearing date / time");
    line("Courtroom / Dept.");
    line("Our side", matter.clientName);
    line("Other side", matter.opposingParty);
    line("Amount in dispute", formatUsd(matter.claimedAmountCents));
    line("State / jurisdiction", matter.jurisdiction);

    y -= 10;
    page.drawText("Our role in this case:", { x: MARGIN_X + 20, y, size: 10, font: fonts.sansBold, color: MUTED });
    const side = matter.clientRole?.role;
    const box = (on: boolean) => (on ? "[X]" : "[  ]");
    page.drawText(`${box(side === "plaintiff")} Plaintiff / Claimant        ${box(side === "defendant")} Defendant / Respondent`, {
      x: MARGIN_X + 170,
      y,
      size: 11,
      font: fonts.body,
      color: INK,
    });

    drawCentered(
      page,
      fonts.bodyItalic,
      "Part 1 is the hearing copy: make one set for the judge, one for the other side, and keep one. Part 2 (Presenter's Notes) is for you only - remove it before copying.",
      10,
      150,
      MUTED
    );
  } else {
    drawCentered(page, fonts.sansBold, "CLIENT INTAKE PACKET", 11, PAGE_H - 90, MUTED);
    drawCentered(page, fonts.bodyBold, matter.title, 22, PAGE_H - 140);
    drawCentered(page, fonts.body, matter.disputeType, 13, PAGE_H - 200, MUTED);
    drawCentered(
      page,
      fonts.sansBold,
      "CONFIDENTIAL - PREPARED FOR ATTORNEY REVIEW",
      10,
      PAGE_H - 260,
      WARN
    );
    drawCentered(
      page,
      fonts.bodyItalic,
      "Contains attorney-client communications and work product. Do not file with a court or share with the opposing party.",
      10,
      PAGE_H - 280,
      MUTED
    );
  }

  const prepared = [
    `Prepared ${today}`,
    opts.preparedBy ? `by ${opts.preparedBy.name} (${opts.preparedBy.role})` : "",
  ]
    .filter(Boolean)
    .join(" ");
  drawCentered(page, fonts.body, prepared, 10, 96, MUTED);
  drawCentered(
    page,
    fonts.bodyItalic,
    "Generated by Justice Amplified. This document organizes records; it is not legal advice and does not establish an attorney-client relationship.",
    8.5,
    76,
    MUTED
  );
}

/* --------------------------------------------------------------- exhibits */

type ExhibitPlan =
  | { mode: "original-pdf"; embedded: PDFEmbeddedPage[] }
  | { mode: "original-image"; image: PDFImage }
  | { mode: "text"; pages: DocumentPage[] }
  | { mode: "missing" };

/**
 * Decides how an exhibit can be reproduced before anything is drawn, so the
 * exhibit list (which comes first) can say which ones need the original brought.
 */
async function planExhibit(
  doc: PDFDocument,
  d: UploadedDocument,
  ws: MatterWorkspace,
  opts: PacketOptions
): Promise<ExhibitPlan> {
  const ext = (d.filename.match(/\.[^.]+$/)?.[0] || "").toLowerCase();
  const bytes = (await opts.readOriginal?.(d)) ?? null;
  if (bytes) {
    try {
      if (ext === ".pdf" || d.mimeType === "application/pdf") {
        const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
        const embedded = await doc.embedPdf(src, src.getPageIndices());
        if (embedded.length) return { mode: "original-pdf", embedded };
      } else if (ext === ".png") {
        return { mode: "original-image", image: await doc.embedPng(bytes) };
      } else if (ext === ".jpg" || ext === ".jpeg") {
        return { mode: "original-image", image: await doc.embedJpg(bytes) };
      }
    } catch {
      // Damaged or unsupported original: fall back to the extracted text.
    }
  }
  const pages = (ws.pagesByDocument[d.id] || []).filter((p) => p.textContent.trim());
  return pages.length ? { mode: "text", pages } : { mode: "missing" };
}

/** Space reserved on exhibit pages for the exhibit stamp (top) and footer (bottom). */
const EXHIBIT_BOX = { x: 36, y: 40, width: PAGE_W - 72, height: PAGE_H - 40 - 48 };

function fitInto(w: number, h: number, box = EXHIBIT_BOX) {
  const scale = Math.min(box.width / w, box.height / h, 1);
  const width = w * scale;
  const height = h * scale;
  return { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height };
}

function appendExhibit(
  w: FlowWriter,
  label: string,
  d: UploadedDocument,
  plan: ExhibitPlan,
  marks: Map<number, PageMark>
): number {
  const { doc, fonts } = w;
  const section = `Exhibit ${label}`;
  const name = d.relativePath || d.filename;

  // Tab / slip sheet.
  const tabIndex = w.newPage();
  const tab = doc.getPage(tabIndex);
  marks.set(tabIndex, { section });
  drawCentered(tab, fonts.sansBold, `EXHIBIT ${label}`, 44, PAGE_H / 2 + 60, ACCENT);
  drawCentered(tab, fonts.body, name, 14, PAGE_H / 2, INK);
  drawCentered(
    tab,
    fonts.body,
    `${KIND_LABELS[d.docKind]}  |  ${d.pageCount} page(s)  |  uploaded ${formatDate(d.uploadedAt)}`,
    10,
    PAGE_H / 2 - 30,
    MUTED
  );
  drawCentered(tab, fonts.mono, `SHA-256 ${d.sha256}`, 7.5, PAGE_H / 2 - 50, MUTED);

  let exPage = 0;
  const mark = (i: number) => marks.set(i, { section, exhibit: { label, page: ++exPage } });

  switch (plan.mode) {
    case "original-pdf":
      // Each original page is scaled onto a fresh Letter page rather than
      // stamped in place, so the exhibit stamp and footer never cover evidence.
      for (const emb of plan.embedded) {
        const i = w.newPage();
        w.page.drawPage(emb, fitInto(emb.width, emb.height));
        mark(i);
      }
      break;
    case "original-image": {
      const i = w.newPage();
      w.page.drawImage(plan.image, fitInto(plan.image.width, plan.image.height));
      mark(i);
      break;
    }
    case "text":
      for (const p of plan.pages) {
        const first = w.newPage();
        w.text(`Text reproduction of ${name} - page ${p.pageNumber}`, {
          font: fonts.sansBold,
          size: 9,
          color: MUTED,
          after: 2,
        });
        if (p.emailMeta) {
          const m = p.emailMeta;
          w.keyValues(
            (
              [
                ["From", m.from || ""],
                ["To", m.to || ""],
                ["Date", m.date || ""],
                ["Subject", m.subject || ""],
              ] as Array<[string, string]>
            ).filter(([, v]) => v),
            70,
            9.5
          );
        }
        w.rule();
        w.text(p.textContent, { font: fonts.mono, size: 8.5, lineHeight: 11 });
        for (let i = first; i < doc.getPageCount(); i++) mark(i);
      }
      break;
    case "missing": {
      const i = w.newPage();
      mark(i);
      w.space(40);
      w.notice(
        "ORIGINAL COULD NOT BE REPRODUCED",
        `"${name}" could not be read or converted (${documentStatusLabel(d.ingestionStatus)}). Bring the original - a printout, the device it is on, or the physical paper - to the hearing and offer it as Exhibit ${label}.`
      );
      break;
    }
  }
  return tabIndex;
}


/* ---------------------------------------------------------------- binder */

async function buildBinder(
  doc: PDFDocument,
  fonts: Fonts,
  ws: MatterWorkspace,
  opts: PacketOptions,
  now: Date
) {
  const { matter, facts, elements, contradictions, questions, documents } = ws;
  const w = new FlowWriter(doc, fonts);
  const marks = new Map<number, PageMark>();
  const toc: TocEntry[] = [];
  const exhibits = selectExhibits(documents);
  const exhibitByDoc = new Map(exhibits.map((e) => [e.doc.id, e.label]));
  const role = matter.clientRole?.role ?? "undetermined";

  const liveFacts = facts.filter((f) => f.verificationStatus !== "attorney_rejected");
  const courtFacts = sortFactsChronologically(
    liveFacts.filter(
      (f) =>
        COURT_READY.includes(f.verificationStatus) ||
        // A party's own account is evidence when given as sworn testimony.
        (f.verificationStatus === "client_claim_unverified" && f.sourceType === "client_narrative")
    )
  );
  const heldBack = liveFacts.filter((f) => !courtFacts.includes(f));

  drawCover(w, ws, "binder", opts, now);
  const sectionCount = 8;
  const tocPages = reserveTocPages(w, sectionCount + exhibits.length + 2);

  const section = (title: string, indent = false) => {
    const pageIndex = w.newPage();
    toc.push({ title, pageIndex, indent });
    return pageIndex;
  };
  const markRange = (from: number, label: string) => {
    for (let i = from; i < doc.getPageCount(); i++) if (!marks.has(i)) marks.set(i, { section: label });
  };

  toc.push({ title: "PART 1 - HEARING COPY", pageIndex: tocPages[tocPages.length - 1] + 1 });

  // 1. Summary of the claim.
  let start = section("1. Summary of the Dispute", true);
  w.heading("Summary of the Dispute");
  w.keyValues([
    ["Our side", matter.clientName],
    ["Other side", [matter.opposingParty, ...matter.opposingAliases.filter((a) => a !== matter.opposingParty).map((a) => `(also known as ${a})`)].join(" ")],
    ["Type of dispute", matter.disputeType],
    ["Amount in dispute", formatUsd(matter.claimedAmountCents)],
    ["Governing law", matter.governingLaw || "Not stated in the documents"],
    ["Venue / forum clause", matter.venueOrArbitration || "None found in the documents"],
  ]);
  w.heading("What happened", 2);
  w.text(matter.clientSummary || "No summary was provided.");
  const amount = matter.claimedAmountCents !== undefined ? formatUsd(matter.claimedAmountCents) : "$________";
  const askJudgment = `A judgment in our favor of ${amount}, plus court costs and any interest the law allows.`;
  const askDismissal = `That the claim against us${
    matter.claimedAmountCents !== undefined ? ` for ${amount}` : ""
  } be dismissed, or reduced to $________.`;
  if (role === "plaintiff") {
    w.heading("What we are asking the court for", 2);
    w.text(askJudgment);
  } else if (role === "defendant") {
    w.heading("What we are asking the court for", 2);
    w.text(askDismissal);
  } else {
    // The side is not known yet (a client may be collecting a debt or
    // defending against a demand), so both are offered.
    w.heading("What we are asking the court for (check one)", 2);
    w.bullet(askJudgment, { marker: "[  ]" });
    w.bullet(askDismissal, { marker: "[  ]" });
  }
  markRange(start, "Summary of the Dispute");

  // 2. Points to prove (or, defending, the points in dispute), each tied to exhibits.
  const pointsTitle =
    role === "defendant" ? "Points in Dispute and Our Evidence" : "Points to Prove and Supporting Evidence";
  start = section(`2. ${pointsTitle}`, true);
  w.heading(pointsTitle);
  w.text(
    role === "defendant"
      ? "Each point below is part of the other side's claim. The evidence cited, attached behind the lettered tabs, bears on whether they can prove it."
      : "Each point below is something the court will expect to see shown. The exhibits cited are attached behind the lettered tabs.",
    { color: MUTED, size: 10 }
  );
  const factById = new Map(facts.map((f) => [f.id, f]));
  if (!elements.length) w.text("No claim elements have been assessed yet.");
  elements.forEach((el, i) => {
    // Labels from the analysis are sometimes already numbered ("1. Formation").
    w.heading(`${i + 1}. ${el.label.replace(/^\s*\d+[.)]\s*/, "")}`, 3);
    // The element summary is internal analysis ("requires reconciliation"); the
    // hearing copy shows only the evidence. The summary goes in the notes.
    const seen = new Set<string>();
    const support = el.supportingFactIds
      .map((id) => factById.get(id))
      .filter((f): f is ExtractedFact => !!f && courtFacts.includes(f))
      .filter((f) => {
        const key = `${f.title}|${citation(f, exhibitByDoc)}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    for (const f of support) {
      w.bullet(`${f.title} (${citation(f, exhibitByDoc)})`, { indent: 12, size: 10.5 });
    }
    if (!support.length) w.text("To be shown by testimony at the hearing.", { indent: 12, size: 10.5, color: MUTED });
  });
  markRange(start, "Points to Prove");

  // 3. Chronology.
  start = section("3. Timeline of Events", true);
  w.heading("Timeline of Events");
  const describe = (f: ExtractedFact) => {
    const quote = f.anchor?.verbatimQuote?.trim();
    // Skip the quote when the summary already repeats it word for word.
    const addQuote = quote && !f.summary.includes(quote.slice(0, 40));
    return `${f.title}: ${f.summary}${addQuote ? `\n"${quote}"` : ""}`;
  };
  const dated = courtFacts.filter((f) => f.eventDate);
  const undated = courtFacts.filter((f) => !f.eventDate);
  if (!dated.length) {
    w.text("No dated, document-supported events are available yet.");
  } else {
    w.table(
      ["Date", "Event", "Evidence"],
      dated.map((f) => [formatDate(f.eventDate), describe(f), citation(f, exhibitByDoc)]),
      [0.16, 0.64, 0.2]
    );
  }
  if (undated.length) {
    w.heading("Key Terms and Records", 2);
    w.table(
      ["Term or record", "Evidence"],
      undated.map((f) => [describe(f), citation(f, exhibitByDoc)]),
      [0.8, 0.2]
    );
  }
  markRange(start, "Timeline of Events");

  // 4. Damages.
  start = section("4. Amount in Dispute", true);
  w.heading("Amount in Dispute");
  const money = sortFactsChronologically(
    courtFacts.filter((f) => f.amountCents !== undefined && (f.category === "payment" || f.category === "damages"))
  );
  if (money.length) {
    w.text("Amounts shown in the evidence:", { size: 10.5 });
    w.table(
      ["Date", "Item", "Amount", "Evidence"],
      money.map((f) => [formatDate(f.eventDate), f.title, formatUsd(f.amountCents), citation(f, exhibitByDoc)]),
      [0.16, 0.46, 0.18, 0.2]
    );
  } else {
    w.text("No individual amounts were extracted from the documents; see the invoices and ledgers in the exhibits.", { size: 10.5 });
  }
  w.keyValues([["Total amount claimed", formatUsd(matter.claimedAmountCents)]], 170, 12);
  markRange(start, "Amount in Dispute");

  // 5. Exhibit list. Reproduction is planned first so the list can say which
  // exhibits are text copies or need the original brought to the hearing.
  const plans = new Map<string, ExhibitPlan>();
  for (const { doc: d } of exhibits) plans.set(d.id, await planExhibit(doc, d, ws, opts));
  const planNote = (p: ExhibitPlan) =>
    p.mode === "text" ? "Text copy - bring original" : p.mode === "missing" ? "Bring original" : "Copy attached";

  start = section("5. Exhibit List", true);
  w.heading("Exhibit List");
  if (!exhibits.length) w.text("No documents have been uploaded.");
  else
    w.table(
      ["Ex.", "Document", "Type", "Pages", "Notes"],
      exhibits.map(({ label, doc: d }) => [
        label,
        d.relativePath || d.filename,
        KIND_LABELS[d.docKind],
        String(d.pageCount),
        planNote(plans.get(d.id)!),
      ]),
      [0.07, 0.43, 0.18, 0.08, 0.24]
    );
  markRange(start, "Exhibit List");

  // 6. Exhibits.
  for (const { label, doc: d } of exhibits) {
    const tabIndex = appendExhibit(w, label, d, plans.get(d.id)!, marks);
    toc.push({ title: `Exhibit ${label} - ${d.relativePath || d.filename}`, pageIndex: tabIndex, indent: true });
  }


  // PART 2 - Presenter's notes.
  const dividerIndex = w.newPage();
  toc.push({ title: "PART 2 - PRESENTER'S NOTES (remove before copying)", pageIndex: dividerIndex });
  marks.set(dividerIndex, { section: "Presenter's Notes" });
  const divider = doc.getPage(dividerIndex);
  divider.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: PAGE_H, color: rgb(0.99, 0.95, 0.9) });
  drawCentered(divider, fonts.sansBold, "STOP", 48, PAGE_H / 2 + 90, WARN);
  drawCentered(divider, fonts.sansBold, "PART 2 - PRESENTER'S NOTES", 20, PAGE_H / 2 + 30, WARN);
  drawCentered(
    divider,
    fonts.body,
    "Everything after this page is for you only. Remove it before making copies for the judge and the other side, and do not hand it up.",
    13,
    PAGE_H / 2 - 20,
    INK
  );

  start = section("6. Hearing Checklist", true);
  w.heading("Hearing Checklist");
  const checklist: string[] = [
    "Read your court's small-claims or civil rules. They control filing, service, exhibit marking, and how many copies to bring.",
    role === "defendant"
      ? "Check the summons or notice for a deadline to file a written response or counterclaim, and meet it. Missing it can mean losing by default."
      : "Confirm the amount claimed is within the court's small-claims limit for your state; if it is higher, you may need to file in a different court or reduce the claim.",
    "Make three copies of Part 1: one for the judge, one for the other side, one for you. Bring the originals of every exhibit.",
    role === "defendant"
      ? "Bring the papers you were served with, and note the date you received them."
      : "Confirm the other side was properly served, and bring the proof of service.",
    "Arrive early. Bring photo ID, the case number, and any witnesses (or signed declarations if your court accepts them).",
    role === "defendant"
      ? "Practice a two-minute answer: what was agreed, what you did, and why the amount they claim is not owed."
      : "Practice a two-minute summary: what was agreed, what you did, what they failed to do, and how much is owed.",
  ];
  if (role === "undetermined") {
    checklist.unshift(
      "Decide which side you are on (plaintiff or defendant), mark it on the cover, and check one request on the summary page. Use \"Ask AI\" in the workspace for a suggestion."
    );
  } else if (matter.clientRole && matter.clientRole.source !== "user") {
    checklist.unshift(
      `Confirm you are the ${role}. This was assessed by ${matter.clientRole.source === "ai" ? "the AI" : "built-in rules"} (${matter.clientRole.confidence} confidence), not set by a person.`
    );
  }
  if (matter.hardDeadlineDate) {
    checklist.unshift(`DEADLINE ${formatDate(matter.hardDeadlineDate)}: ${matter.hardDeadlineReason || "see the notice in the exhibits"}.`);
  }
  if (matter.venueOrArbitration && /arbitrat/i.test(matter.venueOrArbitration)) {
    checklist.unshift("The contract mentions arbitration. Check whether it requires arbitration instead of court before filing.");
  }
  if (
    matter.liabilityCapCents !== undefined &&
    matter.claimedAmountCents !== undefined &&
    matter.liabilityCapCents < matter.claimedAmountCents
  ) {
    checklist.push(
      `The contract's liability cap (${formatUsd(matter.liabilityCapCents)}) is lower than the amount claimed (${formatUsd(matter.claimedAmountCents)}). Expect the other side to raise it.`
    );
  }
  for (const { label, doc: d } of exhibits) {
    const mode = plans.get(d.id)!.mode;
    if (mode === "missing") {
      checklist.push(`Exhibit ${label} (${d.filename}) could not be reproduced. Bring the original.`);
    } else if (mode === "text") {
      checklist.push(`Exhibit ${label} (${d.filename}) is included as a text copy. Bring the original file or a printout.`);
    }
  }
  for (const d of documents) {
    if (d.unreadablePages?.length && d.ingestionStatus !== "duplicate") {
      checklist.push(
        `${d.filename}: page(s) ${d.unreadablePages.join(", ")} could not be read by the scanner. Check them by eye.`
      );
    }
  }
  checklist.forEach((c) => w.bullet(c, { marker: "[  ]", size: 10.5 }));
  markRange(start, "Presenter's Notes");

  start = section("7. Issues the Other Side May Raise", true);
  w.heading("Issues the Other Side May Raise");
  const open = contradictions.filter((c) => !c.resolved);
  if (!open.length) w.text("No unresolved conflicts were flagged in the evidence.");
  for (const c of open) {
    w.heading(`[${c.severity.toUpperCase()}] ${c.title}`, 3);
    w.text(c.description, { size: 10.5 });
  }
  const gaps = elements.filter((e) => e.status !== "supported");
  if (gaps.length) {
    w.heading("Weak or missing proof", 2);
    for (const e of gaps) {
      w.bullet(`${e.label}: ${ELEMENT_STATUS_LABELS[e.status]}`, { font: fonts.bodyBold, size: 10.5 });
      w.text(e.summary, { indent: 14, size: 10 });
      for (const m of e.missingDetails) w.bullet(m, { indent: 14, size: 10 });
    }
  }
  if (matter.legalPlan?.keyVulnerabilities.length) {
    w.heading("Attorney-identified vulnerabilities", 2);
    matter.legalPlan.keyVulnerabilities.forEach((v) => w.bullet(v, { size: 10.5 }));
  }
  markRange(start, "Presenter's Notes");

  start = section("8. Open Items Before the Hearing", true);
  w.heading("Open Items Before the Hearing");
  const pendingQs = questions.filter((q) => q.status === "pending");
  w.heading("Unanswered questions", 2);
  if (!pendingQs.length) w.text("None.", { size: 10.5 });
  pendingQs.forEach((q) => w.bullet(`${q.question} (${q.reason})`, { size: 10.5 }));
  w.heading("Statements left out of Part 1", 2);
  w.text(
    "These were not put in front of the court because no document supports them yet. Find a supporting record, or be ready to testify to them.",
    { size: 10, color: MUTED }
  );
  if (!heldBack.length) w.text("None.", { size: 10.5 });
  sortFactsChronologically(heldBack).forEach((f) =>
    w.bullet(`${formatDate(f.eventDate)} - ${f.title}: ${f.summary} [${STATUS_LABELS[f.verificationStatus]}]`, { size: 10 })
  );
  const uncertain = courtFacts.filter((f) => f.verificationStatus === "uncertain_scan_quote");
  if (uncertain.length) {
    w.heading("Check these quotes against the originals", 2);
    uncertain.forEach((f) => w.bullet(`${f.title} (${citation(f, exhibitByDoc)})`, { size: 10.5 }));
  }
  if (matter.legalPlan) {
    w.heading("Attorney strategy", 2);
    w.text(matter.legalPlan.executiveThesis, { size: 10.5 });
    matter.legalPlan.steps.forEach((s, i) => {
      w.bullet(`${i + 1}. [${s.priority.replace(/_/g, " ")}] ${s.title}`, { font: fonts.bodyBold, size: 10.5 });
      s.actionItems.forEach((a) => w.bullet(a, { indent: 14, size: 10 }));
    });
  }
  markRange(start, "Presenter's Notes");

  drawToc(doc, fonts, tocPages, toc);
  tocPages.forEach((i) => marks.set(i, { section: "Table of Contents" }));
  stampFooters(doc, fonts, marks, matter.title);
}

/* ---------------------------------------------------------------- intake */

async function buildIntake(
  doc: PDFDocument,
  fonts: Fonts,
  ws: MatterWorkspace,
  opts: PacketOptions,
  now: Date
) {
  const { matter, facts, elements, contradictions, questions, documents, auditEvents, metrics } = ws;
  const w = new FlowWriter(doc, fonts);
  const marks = new Map<number, PageMark>();
  const toc: TocEntry[] = [];

  drawCover(w, ws, "intake", opts, now);
  const tocPages = reserveTocPages(w, 10);

  const section = (title: string) => {
    const pageIndex = w.newPage();
    toc.push({ title, pageIndex });
    return pageIndex;
  };
  const markRange = (from: number, label: string) => {
    for (let i = from; i < doc.getPageCount(); i++) if (!marks.has(i)) marks.set(i, { section: label });
  };

  let start = section("1. Client and Matter");
  w.heading("Client and Matter");
  w.keyValues([
    ["Client", matter.clientName],
    ["Client email", matter.clientEmail || "—"],
    ["Opposing party", matter.opposingParty],
    ["Also known as", matter.opposingAliases.join(", ") || "—"],
    ["Jurisdiction", matter.jurisdiction],
    ["Dispute type", matter.disputeType],
    ["Amount claimed", formatUsd(matter.claimedAmountCents)],
    ["Stage", matter.stage.replace(/_/g, " ")],
    ["Urgency", matter.urgency.replace(/_/g, " ")],
    [
      "Hard deadline",
      matter.hardDeadlineDate
        ? `${formatDate(matter.hardDeadlineDate)} - ${matter.hardDeadlineReason || "reason not given"}`
        : "None reported",
    ],
    [
      "Client's side",
      matter.clientRole
        ? `${CLIENT_ROLE_LABELS[matter.clientRole.role]} - ${CLIENT_ROLE_SOURCE_LABELS[matter.clientRole.source]}${
            matter.clientRole.source !== "user" ? `, ${matter.clientRole.confidence} confidence` : ""
          }. ${matter.clientRole.rationale}${matter.clientRole.evidence
            .map((a) => ` "${a.verbatimQuote}" (${a.documentName}, p. ${a.pageNumber})`)
            .join("")}`
        : "Not determined yet",
    ],
    ["Engagement acknowledged", matter.engagementAcknowledged ? "Yes" : "No"],
    ["Opened", formatDate(matter.createdAt)],
  ]);
  if (matter.urgency === "critical_deadline") {
    w.notice("URGENT DEADLINE", `${formatDate(matter.hardDeadlineDate)}: ${matter.hardDeadlineReason || "Review immediately."}`);
  }
  w.heading("Conflict check", 2);
  w.keyValues([
    ["Status", matter.conflictStatus.replace(/_/g, " ")],
    ["Notes", matter.conflictNotes || "—"],
  ]);
  if (matter.conflictStatus !== "clear") {
    w.notice("CONFLICT REVIEW REQUIRED", "Resolve the conflict check before accepting the engagement or giving advice.");
  }
  w.heading("Client's account", 2);
  w.text(matter.clientSummary || "No summary was provided.");
  markRange(start, "Client and Matter");

  start = section("2. Key Contract Terms");
  w.heading("Key Contract Terms");
  w.keyValues([
    ["Governing law", matter.governingLaw || "Not found"],
    ["Venue / arbitration", matter.venueOrArbitration || "Not found"],
    ["Cure period", matter.curePeriodDays !== undefined ? `${matter.curePeriodDays} days` : "Not found"],
    ["Liability cap", matter.liabilityCapCents !== undefined ? formatUsd(matter.liabilityCapCents) : "Not found"],
  ]);
  w.heading("Evidence quality", 2);
  w.keyValues([
    ["Files received", `${metrics.coverage.totalFiles} (${metrics.coverage.parsedOk + metrics.coverage.ocrCompleted} readable)`],
    ["Facts extracted", String(metrics.totalFacts)],
    ["Quote provenance rate", `${metrics.provenancePassRate}%`],
    ["Unresolved red flags", String(metrics.unresolvedContradictions)],
    ["Pending client questions", String(metrics.pendingClarifications)],
  ]);
  markRange(start, "Key Contract Terms");

  start = section("3. Claim Elements");
  w.heading("Claim Elements");
  if (!elements.length) w.text("No elements have been assessed yet.");
  for (const el of elements) {
    w.heading(`${el.label} - ${ELEMENT_STATUS_LABELS[el.status]}`, 3);
    w.text(el.summary, { size: 10.5 });
    for (const m of el.missingDetails) w.bullet(`Missing: ${m}`, { indent: 12, size: 10 });
  }
  markRange(start, "Claim Elements");

  start = section("4. Facts and Sources");
  w.heading("Facts and Sources");
  w.table(
    ["Date", "Fact", "Status", "Source"],
    sortFactsChronologically(facts).map((f) => [
      formatDate(f.eventDate),
      `${f.title}: ${f.summary}${f.amountCents !== undefined ? ` (${formatUsd(f.amountCents)})` : ""}${f.attorneyNote ? `\nNote: ${f.attorneyNote}` : ""}`,
      STATUS_LABELS[f.verificationStatus],
      f.anchor ? `${f.anchor.documentName}, p. ${f.anchor.pageNumber}` : f.sourceType.replace(/_/g, " "),
    ]),
    [0.14, 0.5, 0.17, 0.19]
  );
  markRange(start, "Facts and Sources");

  start = section("5. Red Flags and Contradictions");
  w.heading("Red Flags and Contradictions");
  if (!contradictions.length) w.text("None flagged.");
  for (const c of contradictions) {
    w.heading(`[${c.severity.toUpperCase()}${c.resolved ? " - RESOLVED" : ""}] ${c.title}`, 3);
    w.text(c.description, { size: 10.5 });
  }
  markRange(start, "Red Flags");

  start = section("6. Questions for the Client");
  w.heading("Questions for the Client");
  if (!questions.length) w.text("None.");
  for (const q of questions) {
    w.heading(q.question, 3);
    w.keyValues([
      ["Why it matters", q.reason],
      ["Status", q.status],
      ["Client's answer", q.clientAnswer ? `${q.clientAnswer}${q.answeredAt ? ` (${formatDate(q.answeredAt)})` : ""}` : "—"],
    ], 120, 10);
  }
  markRange(start, "Client Questions");

  start = section("7. Document Inventory");
  w.heading("Document Inventory");
  w.table(
    ["File", "Type", "Status", "Pages", "SHA-256"],
    documents.map((d) => [
      `${d.relativePath || d.filename}${d.unreadablePages?.length ? `\nUnreadable pages: ${d.unreadablePages.join(", ")}` : ""}`,
      KIND_LABELS[d.docKind],
      documentStatusLabel(d.ingestionStatus),
      String(d.pageCount),
      d.sha256.slice(0, 16),
    ]),
    [0.36, 0.17, 0.2, 0.08, 0.19]
  );
  markRange(start, "Document Inventory");

  if (matter.legalPlan) {
    start = section("8. Attorney Strategy");
    w.heading("Attorney Strategy");
    w.text(matter.legalPlan.executiveThesis);
    if (matter.legalPlan.winningLeverage.length) {
      w.heading("Leverage", 2);
      matter.legalPlan.winningLeverage.forEach((l) => w.bullet(l, { size: 10.5 }));
    }
    if (matter.legalPlan.keyVulnerabilities.length) {
      w.heading("Vulnerabilities", 2);
      matter.legalPlan.keyVulnerabilities.forEach((v) => w.bullet(v, { size: 10.5 }));
    }
    matter.legalPlan.steps.forEach((s, i) => {
      w.heading(`${i + 1}. [${s.priority.replace(/_/g, " ")}] ${s.title}`, 3);
      w.text(s.rationale, { size: 10.5 });
      s.actionItems.forEach((a) => w.bullet(a, { indent: 12, size: 10 }));
    });
    markRange(start, "Attorney Strategy");
  }

  start = section(`${matter.legalPlan ? 9 : 8}. Activity Log`);
  w.heading("Activity Log");
  w.table(
    ["When", "Who", "What"],
    auditEvents
      .slice()
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((e) => [`${formatDate(e.createdAt)} ${e.createdAt.slice(11, 16)} UTC`, e.actor.replace(/_/g, " "), e.detail]),
    [0.24, 0.14, 0.62],
    9
  );
  markRange(start, "Activity Log");

  drawToc(doc, fonts, tocPages, toc);
  tocPages.forEach((i) => marks.set(i, { section: "Table of Contents" }));
  stampFooters(doc, fonts, marks, `${matter.title} - CONFIDENTIAL`);
}

/* ------------------------------------------------------------------ entry */

export async function buildPacketPdf(
  ws: MatterWorkspace,
  opts: PacketOptions
): Promise<Uint8Array> {
  const now = opts.now ?? new Date();
  const doc = await PDFDocument.create();
  const fonts = await embedFonts(doc);
  doc.setTitle(`${ws.matter.title} - ${PACKET_LABELS[opts.kind]}`);
  doc.setSubject(PACKET_LABELS[opts.kind]);
  doc.setProducer("Justice Amplified");
  doc.setCreator("Justice Amplified");
  doc.setCreationDate(now);

  if (opts.kind === "binder") await buildBinder(doc, fonts, ws, opts, now);
  else await buildIntake(doc, fonts, ws, opts, now);

  return doc.save();
}
