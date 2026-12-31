import { elementName } from "@/lib/client/labels";
import { uploadProgress } from "@/lib/client/requests";
import { isFirmWork } from "@/lib/domain/responsibilities";
import type { ClientNextStep, MatterWorkspace } from "@/lib/domain/types";

/*
 * What there is to do next, split by who does it. A client answers questions
 * and uploads records they already have. Each request for a record names the
 * disputed point it is about. Nothing here makes up a deadline, a notice or a
 * duty: a step exists because something on the case is open.
 */

/** Short and stable, so an upload stays tied to its request between runs. */
export function requestId(text: string): string {
  let h = 5381;
  for (const c of text.toLowerCase().replace(/\s+/g, " ").trim()) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return `need-${h.toString(36)}`;
}

const lower = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const plain = (s: string) => s.trim().replace(/[.\s]+$/, "");

function fromTheRecord(ws: MatterWorkspace): ClientNextStep[] {
  const steps: ClientNextStep[] = [];
  const base = { checklist: [] as string[], completed: false };

  const pending = ws.questions.filter((q) => q.status === "pending");
  if (pending.length > 0) {
    steps.push({
      ...base,
      id: "step-answer-questions",
      priority: "immediate",
      category: "counsel_prep",
      title: pending.length === 1 ? "Answer 1 open question" : `Answer ${pending.length} open questions`,
      whyItMatters: "Your answers fill in what the documents leave out.",
      checklist: pending.slice(0, 4).map((q) => q.question),
    });
  }
  if ((ws.matter.clientRole?.role ?? "undetermined") === "undetermined") {
    steps.push({
      ...base,
      id: "step-confirm-role",
      priority: "this_week",
      category: "counsel_prep",
      title: "Tell us which side of the dispute you are on",
      whyItMatters: "It decides which facts have to be proved, and by whom.",
    });
  }
  for (const e of ws.elements) {
    if (e.status === "supported") continue;
    const point = elementName(e.label);
    for (const missing of e.missingDetails.slice(0, 2)) {
      const record = plain(missing);
      steps.push({
        ...base,
        id: requestId(`${e.elementKey}|${record}`),
        priority: "this_week",
        category: "documentation",
        title: `Upload if you have it: ${lower(record)}`,
        whyItMatters: `It bears on an open point in the case: ${lower(point)}.`,
        evidence: { disputedPoint: point, record, route: isFirmWork(record) ? "firm" : "client" },
      });
    }
  }
  for (const f of ws.facts) {
    if (f.sourceType !== "client_narrative" || f.verificationStatus !== "client_claim_unverified") continue;
    if (f.amountCents === undefined) continue;
    steps.push({
      ...base,
      id: requestId(`claim|${f.title}`),
      priority: "this_week",
      category: "documentation",
      title: "Upload records that show how you worked out the amount",
      whyItMatters: `You told us: ${plain(f.summary)}. No document backs it up yet.`,
      evidence: { disputedPoint: plain(f.summary), record: "Invoices, payment records or statements", route: "client" },
    });
    break;
  }
  return steps.slice(0, 8);
}

/** Every step, with who does it and how far its uploads have come. */
function allSteps(ws: MatterWorkspace): ClientNextStep[] {
  const saved = ws.matter.clientNextSteps;
  const confirmedDates = new Set((ws.deadlines ?? []).filter((d) => d.basis?.confirmed && !d.completed).map((d) => d.dueDate));
  return (saved?.length ? saved : fromTheRecord(ws))
    // Older saved lists carry blanket instructions to preserve everything.
    .filter((s) => s.category !== "preserve_evidence" && s.id !== "step-deadline-watch")
    .map((s) => {
      const owner =
        s.owner === "firm" || s.evidence?.route === "firm" || isFirmWork(`${s.title}. ${s.evidence?.record ?? ""}`)
          ? "firm"
          : "client";
      const step: ClientNextStep = {
        ...s,
        owner,
        // A date a person hasn't confirmed is no reason to hurry anyone.
        dueDate: s.dueDate && confirmedDates.has(s.dueDate) ? s.dueDate : undefined,
      };
      if (owner === "firm" || !needsUpload(step)) return step;
      const uploads = uploadProgress(
        s.evidence ?? { record: s.title },
        (ws.requestUploads ?? []).filter((u) => u.key === `step-${s.id}`).map((u) => u.documentId),
        ws
      );
      return { ...step, uploads, completed: Boolean(s.completed) || uploads.state === "matched" };
    });
}

/** Settled by a file, never by ticking it off. */
export const needsUpload = (s: ClientNextStep): boolean =>
  s.id !== "step-answer-questions" && (Boolean(s.evidence) || s.category === "documentation");

/** What the client can do: answer, confirm, or upload something they have. */
export function resolveClientNextSteps(ws: MatterWorkspace): ClientNextStep[] {
  return allSteps(ws).filter((s) => s.owner === "client");
}

/** What the legal team takes care of. */
export function resolveFirmSteps(ws: MatterWorkspace): ClientNextStep[] {
  return allSteps(ws).filter((s) => s.owner === "firm");
}
