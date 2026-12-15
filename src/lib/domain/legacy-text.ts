import type {
  AuditEvent,
  ContradictionFlag,
  UploadedDocument,
} from "./types";

/**
 * Older versions of the pipeline stored user-visible text that named the AI
 * provider, pointed at `.env` keys, or echoed raw API errors. New runs write
 * plain-language text; this rewrites those older records at read time so they
 * never reach the browser. Stored rows (including the audit log) are left
 * untouched.
 */

const PROVIDER = "(?:gemini|openai|anthropic|deterministic|unconfigured)";
const SCAN_RETRY = "This document couldn't be scanned yet. Click Re-Run AI to try again.";
const LOOKS_INTERNAL = /\.env\b|API[_ ]?KEY|api key|https?:\/\/|\bprovider\b/i;

export function scrubDocumentNote(note: string | undefined): string | undefined {
  if (!note) return note;
  if (note.startsWith("AI document scan failed")) return SCAN_RETRY;
  if (note.startsWith("Original archived and working copy prepared")) return "Pending";
  if (note.startsWith("Working copy missing on disk")) {
    return "This file could not be found. Please upload it again.";
  }
  if (note.startsWith("Invalid or corrupt PDF structure")) {
    return "This PDF appears to be damaged and could not be opened.";
  }
  if (note.startsWith("Empty 0-byte file uploaded")) {
    return "This file is empty and cannot be scanned.";
  }
  if (note === "AI scanner found 0 pages.") return "No pages were found in this document.";

  const dup = note.match(/^Exact byte-for-byte duplicate of "(.*)" \(SHA-256 [0-9a-f]+\)$/);
  if (dup) return `Exact duplicate of "${dup[1]}".`;

  const cleaned = note
    .replace(new RegExp(`AI \\(${PROVIDER}\\) scanned & extracted all`, "g"), "Scanned & read all")
    .replace(new RegExp(`AI \\(${PROVIDER}\\) scanned & read`, "g"), "Scanned & read")
    .replace(new RegExp(`AI \\(${PROVIDER}\\) scanned`, "g"), "Read")
    .replace(/^AI scanned all (\d+) page\(s\) from the working copy, but/, "Scanned all $1 page(s), but");
  return LOOKS_INTERNAL.test(cleaned) ? SCAN_RETRY : cleaned;
}

const RISK_FLAG_REWRITES: Array<{
  title: RegExp;
  newTitle: string;
  description: string;
}> = [
  {
    title: /^AI Model Not Configured/,
    newTitle: "AI Analysis Pending",
    description:
      "Your files are safely stored. AI analysis isn't available right now; click Re-Run AI later to scan and analyze these documents.",
  },
  {
    title: new RegExp(`^AI Pipeline Error \\(${PROVIDER}\\)$`),
    newTitle: "AI Analysis Interrupted",
    description:
      "The AI analysis stopped before it finished. Your uploaded files are safely stored; click Re-Run AI to try again.",
  },
  {
    title: new RegExp(`^AI Document Scan Failed \\(${PROVIDER}\\)$`),
    newTitle: "Documents Could Not Be Read",
    description:
      "None of the documents could be read yet. Your uploaded files are safely stored; click Re-Run AI to try again.",
  },
  {
    title: new RegExp(`^AI Analysis Failed \\(${PROVIDER}\\)$`),
    newTitle: "AI Analysis Failed",
    description:
      "The AI couldn't finish analyzing this case. Your uploaded files are safely stored; click Re-Run AI to try again.",
  },
];

export function scrubRiskFlag(flag: ContradictionFlag): ContradictionFlag {
  for (const r of RISK_FLAG_REWRITES) {
    if (r.title.test(flag.title)) {
      return { ...flag, title: r.newTitle, description: r.description };
    }
  }
  return flag;
}

const AUDIT_REWRITES: Record<string, { action: string; detail: string }> = {
  AI_PROVIDER_REQUIRED: {
    action: "AI_ANALYSIS_PENDING",
    detail: "Files archived; AI scan and analysis pending.",
  },
  AI_PIPELINE_ERROR: {
    action: "AI_ANALYSIS_INTERRUPTED",
    detail: "AI analysis stopped before finishing; awaiting re-run.",
  },
  AI_ANALYSIS_FAILED: {
    action: "AI_ANALYSIS_FAILED",
    detail: "AI analysis did not complete; awaiting re-run.",
  },
  AI_SCAN_FAILED: {
    action: "AI_SCAN_FAILED",
    detail: "None of the documents could be read; awaiting re-run.",
  },
};

function mentionsInternals(text: string): boolean {
  return (
    LOOKS_INTERNAL.test(text) ||
    new RegExp(`\\b${PROVIDER}\\b`, "i").test(text) ||
    /AI document scan failed/.test(text)
  );
}

export function scrubAuditEvent(ev: AuditEvent): AuditEvent {
  const rewrite = AUDIT_REWRITES[ev.action];
  if (rewrite && (ev.action === "AI_PROVIDER_REQUIRED" || mentionsInternals(ev.detail))) {
    return { ...ev, action: rewrite.action, detail: rewrite.detail };
  }
  const uploaded = ev.detail.match(
    /^Archived (\d+) immutable original file\(s\) \(SHA-256\) and prepared isolated working copies for AI scanning\.$/
  );
  if (uploaded) {
    return { ...ev, detail: `Uploaded ${uploaded[1]} file(s); originals preserved unchanged.` };
  }
  const detail = ev.detail.replace(
    new RegExp(`AI model \\(${PROVIDER}\\)( scanned working copies across)?`, "g"),
    (_m, scanned: string | undefined) => (scanned ? "AI scanned" : "AI")
  );
  return detail === ev.detail ? ev : { ...ev, detail };
}

export function scrubDocument(doc: UploadedDocument): UploadedDocument {
  const statusNote = scrubDocumentNote(doc.statusNote);
  return statusNote === doc.statusNote ? doc : { ...doc, statusNote };
}
