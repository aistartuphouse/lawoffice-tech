import type { IngestionStatus } from "./types";

/** Plain-language labels for document statuses shown to users. */
const LABELS: Record<IngestionStatus, string> = {
  pending_ai_scan: "Pending",
  parsed_ok: "Ready",
  ocr_completed: "Ready",
  ocr_needed: "Unreadable pages",
  duplicate: "Duplicate",
  corrupt_unreadable: "Unreadable",
  unsupported: "Unsupported format",
  ai_scan_failed: "Scan failed",
};

export function documentStatusLabel(status: IngestionStatus): string {
  return LABELS[status] ?? "Pending";
}
