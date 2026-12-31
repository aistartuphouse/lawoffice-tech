/*
 * Whether the files sent for a request settle it. Worked out from the files as
 * they are now, so removing or replacing one opens the request again. Nobody
 * ticks an upload off by hand; counsel can accept a file the check doesn't
 * recognize.
 */
import type {
  DocumentKind,
  DocumentPage,
  UploadedDocument,
  UploadProgress,
  WorkItem,
} from "@/lib/domain/types";
import { findDates } from "@/lib/evidence/dates";

export interface RequestedRecord {
  /** What was asked for, in plain words. */
  record: string;
  period?: string;
}

const RECORD_TYPES: Array<{ name: RegExp; signs: RegExp; atLeast: number; kinds?: DocumentKind[] }> = [
  {
    name: /\b(?:bank|merchant|credit card|processor|account) (?:account )?(?:statements?|records?)\b/i,
    signs: /\b(?:statement|account|deposits?|withdrawals?|balance|transactions?|payouts?|bank|merchant)\b/gi,
    atLeast: 3,
  },
  {
    name: /\btax (?:returns?|filings?|records?)\b/i,
    signs: /\b(?:tax return|1040|1120|1120s|1065|taxable income|internal revenue|irs|schedule [a-k](?:-\d)?)\b/gi,
    atLeast: 1,
  },
  {
    name: /\b(?:analytics|metrics|traffic|server (?:logs?|records?))\b/i,
    signs: /\b(?:views?|watch time|subscribers?|impressions?|analytics|reach|engagement|sessions?|pageviews?|visitors?|requests?|bandwidth)\b/gi,
    atLeast: 2,
  },
  {
    name: /\b(?:affidavits?|declarations?|sworn statements?)\b/i,
    signs: /\b(?:affidavit|declaration|sworn|penalty of perjury|notary)\b/gi,
    atLeast: 1,
  },
  {
    name: /\b(?:valuations?|discounted cash flow|dcf|appraisals?)\b/i,
    signs: /\b(?:valuation|discounted cash flow|dcf|enterprise value|discount rate|wacc|terminal value|appraisal|appraised)\b/gi,
    atLeast: 1,
  },
  {
    name: /\b(?:invoices?|ledgers?|billing records?)\b/i,
    signs: /\b(?:invoice|amount due|bill to|ledger|balance due)\b/gi,
    atLeast: 1,
    kinds: ["invoice_ledger"],
  },
  {
    name: /\b(?:receipts?|proof of payment|payment (?:confirmations?|records?)|cancelled checks?|wire)\b/i,
    signs: /\b(?:receipt|paid|payment|wire|remittance|check no|confirmation)\b/gi,
    atLeast: 1,
  },
  {
    name: /\b(?:contracts?|agreements?|leases?|amendments?)\b/i,
    signs: /\b(?:agreement|contract|lease|amendment|parties|hereby|hereto|whereas|terms)\b/gi,
    atLeast: 2,
    kinds: ["contract"],
  },
  {
    name: /\b(?:e-?mails?|messages?|texts?|correspondence|letters?)\b/i,
    signs: /\b(?:from:|to:|subject:|sent:|dear|regards|sincerely|email|message)/gi,
    atLeast: 2,
    kinds: ["correspondence"],
  },
];

const COMMON = new Set(
  "a an and any all are as at be been by copy copies complete current document documents each file files for from full have if in into is it its of on or other our please proof provide record records relevant send share showing signed supporting that the their them these this to upload was were what when where which with you your need needed missing evidence existing available actual exact original clear clearer page pages".split(
    " "
  )
);
const stem = (w: string) => w.replace(/(?:ies|es|s|ed|ing)$/, "");
const terms = (text: string) => [
  ...new Set(
    (text.toLowerCase().match(/[a-z][a-z0-9]{2,}/g) ?? []).filter((w) => !COMMON.has(w)).map(stem)
  ),
];

export type FileCheck = "matched" | "unrelated" | "checking" | "failed";

/** Whether this file is the kind of record that was asked for. */
export function fileMatches(
  request: RequestedRecord,
  doc: UploadedDocument,
  pages: DocumentPage[]
): FileCheck {
  if (doc.ingestionStatus === "pending_ai_scan") return "checking";
  if (["ai_scan_failed", "ocr_needed", "corrupt_unreadable", "unsupported"].includes(doc.ingestionStatus)) {
    return "failed";
  }
  const text = pages
    .filter((p) => p.readabilityStatus !== "unreadable")
    .map((p) => p.textContent)
    .join("\n");
  if (!text.trim()) return "failed";
  const hay = `${doc.filename.replace(/[_.-]+/g, " ")}\n${doc.description ?? ""}\n${text}`;
  const type = RECORD_TYPES.find((t) => t.name.test(request.record));
  if (type) {
    if (type.kinds?.includes(doc.docKind)) return "matched";
    const signs = new Set((hay.match(type.signs) ?? []).map((s) => s.toLowerCase()));
    return signs.size >= type.atLeast ? "matched" : "unrelated";
  }
  const wanted = terms(request.record);
  if (wanted.length === 0) return "matched";
  const have = new Set(terms(hay));
  const found = wanted.filter((w) => have.has(w)).length;
  return found >= Math.max(1, Math.ceil(wanted.length / 2)) ? "matched" : "unrelated";
}

/** "2022 to 2024" asks for each year in between as well. */
function yearsIn(text = ""): number[] {
  const years = [...new Set(findDates(text).flatMap((d) => (d.year ? [d.year] : [])))].sort();
  if (years.length === 2 && /\b(?:to|through|until|thru)\b|[-–]/.test(text) && years[1] - years[0] < 30) {
    return Array.from({ length: years[1] - years[0] + 1 }, (_, i) => years[0] + i);
  }
  return years;
}

export function uploadProgress(
  request: RequestedRecord,
  documentIds: string[],
  ws: { documents: UploadedDocument[]; pagesByDocument: Record<string, DocumentPage[]> }
): UploadProgress {
  const byId = new Map(ws.documents.map((d) => [d.id, d]));
  const replacedBy = new Map(
    ws.documents.filter((d) => d.replacesDocumentId).map((d) => [d.replacesDocumentId!, d.id])
  );
  const docs = new Map<string, UploadedDocument>();
  for (let id of documentIds) {
    // Follow a newer version, and a second copy back to the file it repeats.
    for (let i = 0; i < 20 && replacedBy.has(id); i++) id = replacedBy.get(id)!;
    let doc = byId.get(id);
    if (doc?.ingestionStatus === "duplicate" && doc.duplicateOfDocId) doc = byId.get(doc.duplicateOfDocId);
    if (doc) docs.set(doc.id, doc);
  }
  const files = [...docs.values()];
  const result = (state: UploadProgress["state"], message?: string): UploadProgress => ({
    state,
    message,
    documentIds: files.map((d) => d.id),
  });
  if (files.length === 0) return result("none");

  const checks = files.map((d) => ({ doc: d, check: fileMatches(request, d, ws.pagesByDocument[d.id] ?? []) }));
  const good = checks.filter((c) => c.check === "matched").map((c) => c.doc);
  if (good.length > 0) {
    const text = good
      .map((d) => `${d.filename.replace(/[_.-]+/g, " ")}\n${(ws.pagesByDocument[d.id] ?? []).map((p) => p.textContent).join("\n")}`)
      .join("\n");
    const covered = new Set(findDates(text).flatMap((d) => (d.year ? [d.year] : [])));
    const missing = yearsIn(request.period).filter((y) => !covered.has(y));
    if (missing.length > 0) {
      return result("partial", `Received. Still needed for ${new Intl.ListFormat("en").format(missing.map(String))}.`);
    }
    const unread = good.find((d) => d.unreadablePages?.length);
    if (unread) {
      const n = unread.unreadablePages!;
      return result(
        "partial",
        `Page${n.length === 1 ? "" : "s"} ${n.join(", ")} of ${unread.filename} could not be read. Upload a clearer copy of ${n.length === 1 ? "that page" : "those pages"}.`
      );
    }
    return result("matched");
  }
  if (checks.some((c) => c.check === "checking")) return result("checking", "Received. We are checking that it matches.");
  const last = checks[checks.length - 1];
  return last.check === "failed"
    ? result("failed", `We couldn't read ${last.doc.filename}. Upload a clearer copy.`)
    : result(
        "unrelated",
        `${last.doc.filename} doesn't look like what was asked for. Upload the right file, or ask your legal team to accept this one.`
      );
}

/** Requests that a file settles. Nobody can mark these done by hand. */
export const UPLOAD_WORK_KINDS: readonly WorkItem["kind"][] = ["missing_documents", "signature"];

export const requestedRecord = (w: Pick<WorkItem, "title" | "detail" | "evidence">): RequestedRecord =>
  w.evidence ? { record: w.evidence.record, period: w.evidence.period } : { record: w.title, period: w.title };

/** The open request a file plainly answers, going by its name alone. */
export function requestNamedBy(
  filename: string,
  requests: Array<{ key: string; record: string }>
): string | undefined {
  const name = new Set(terms(filename.replace(/\.\w+$/, "").replace(/[_.-]+/g, " ")));
  const hits = requests.filter((r) => {
    const wanted = terms(r.record);
    return wanted.length >= 2 && wanted.every((w) => name.has(w));
  });
  return hits.length === 1 ? hits[0].key : undefined;
}
