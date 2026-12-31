import { paperLabel } from "@/lib/domain/responsibilities";
import type {
  DocumentPage,
  FirmItem,
  MatterWorkspace,
  UploadedDocument,
  WorkItem,
  WorkItemKind,
  WorkItemStatus,
} from "@/lib/domain/types";
import { resolveFirmSteps } from "@/lib/pipeline/client-steps";
import { requestedRecord, UPLOAD_WORK_KINDS, uploadProgress } from "./requests";

/** A request for a file stands where its files stand, unless counsel closed it. */
export function withUploads(
  w: WorkItem,
  links: Array<{ key: string; documentId: string }>,
  ws: { documents: UploadedDocument[]; pagesByDocument: Record<string, DocumentPage[]> }
): WorkItem {
  if (!UPLOAD_WORK_KINDS.includes(w.kind)) return w;
  const uploads = uploadProgress(
    requestedRecord(w),
    links.filter((l) => l.key === `work-${w.id}`).map((l) => l.documentId),
    ws
  );
  if (w.status === "completed" || uploads.state === "none") return { ...w, uploads };
  const status: WorkItemStatus =
    uploads.state === "matched" ? "completed" : uploads.state === "checking" ? "in_progress" : "awaiting_client";
  return { ...w, uploads, status };
}

/** What a client reads. Counsel's own titles can say more than a client should see. */
const FIRM_TITLE: Partial<Record<WorkItemKind, string>> = {
  review_complaint: "Reviewing a court paper",
  approve_demand_letter: "Reviewing a letter to the other side",
  confirm_venue: "Confirming where the case belongs",
  review_client_responses: "Reading your answers",
  verify_evidence: "Checking the evidence against your files",
  confirm_deadlines: "Confirming the dates found in your files",
  approve_delivery: "Reviewing a document before it is shared with you",
  attorney_review: "Reviewing your case",
};

const FIRM_STATUS: Record<WorkItemStatus, string> = {
  pending: "With your legal team",
  awaiting_attorney: "With your legal team",
  in_progress: "Being worked on",
  awaiting_client: "Waiting for you",
  completed: "Done",
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function listFirmItems(ws: MatterWorkspace): FirmItem[] {
  const items: FirmItem[] = [];
  const kinds = new Set<string>();
  for (const w of ws.workItems ?? []) {
    const request = w.kind === "document_request";
    const title = request ? `Your request for ${paperLabel(w.refId)}` : FIRM_TITLE[w.kind];
    // One line for each kind of review, however many are open.
    if (!title || (!request && (w.status === "completed" || kinds.has(w.kind)))) continue;
    kinds.add(w.kind);
    items.push({ id: w.id, title, status: FIRM_STATUS[w.status], done: w.status === "completed" });
  }
  for (const s of resolveFirmSteps(ws)) {
    items.push({
      id: s.id,
      title: s.evidence ? `Getting ${s.evidence.record.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}` : cap(s.title),
      status: s.completed ? "Done" : "With your legal team",
      done: Boolean(s.completed),
    });
  }
  return items.sort((a, b) => Number(a.done) - Number(b.done));
}
