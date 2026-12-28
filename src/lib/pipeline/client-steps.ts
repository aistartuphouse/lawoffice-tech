import type {
  ClientNextStep,
  MatterWorkspace,
} from "@/lib/domain/types";

/**
 * Returns the matter's stored client-facing next steps, or synthesizes a
 * clear, matter-specific checklist from the workspace's facts, deadlines,
 * elements, questions, and document coverage when none were stored yet.
 */
export function resolveClientNextSteps(ws: MatterWorkspace): ClientNextStep[] {
  const { matter, documents, facts, elements, contradictions, questions, deadlines } = ws;

  if (matter.clientNextSteps && matter.clientNextSteps.length > 0) {
    return matter.clientNextSteps;
  }

  const steps: ClientNextStep[] = [];
  const role = matter.clientRole?.role ?? "undetermined";
  const openDeadlines = (deadlines || []).filter((d) => !d.completed);
  const criticalOrHard =
    openDeadlines.find((d) => d.kind === "hard_deadline") ||
    openDeadlines.find((d) => d.priority === "critical");
  const nextDeadline =
    criticalOrHard ||
    openDeadlines[0] ||
    (matter.hardDeadlineDate
      ? {
          dueDate: matter.hardDeadlineDate,
          title: matter.hardDeadlineReason || "Reported deadline",
        }
      : undefined);

  if (nextDeadline) {
    const otherDeadlines = openDeadlines
      .filter((d) => d.dueDate !== nextDeadline.dueDate || d.title !== nextDeadline.title)
      .slice(0, 2)
      .map((d) => `Also track ${d.dueDate}: ${d.title}.`);
    steps.push({
      id: "step-deadline-watch",
      priority: "immediate",
      category: "deadlines",
      title: `Calendar and prepare for ${nextDeadline.dueDate} deadline`,
      whyItMatters: `Missing "${nextDeadline.title}" can waive rights, trigger default, or forfeit claims.`,
      dueDate: nextDeadline.dueDate,
      checklist: [
        ...otherDeadlines,
        "Set calendar reminders 7 days, 3 days, and 24 hours before the due date.",
        "Confirm with your attorney whether a court filing, written response, or formal notice must go out before that date.",
        "Do not wait until the final day if service by mail or certified courier is required.",
      ],
      completed: false,
    });
  }

  const problemDocs = documents.filter(
    (d) =>
      d.ingestionStatus === "ocr_needed" ||
      d.ingestionStatus === "corrupt_unreadable" ||
      d.ingestionStatus === "ai_scan_failed" ||
      (d.unreadablePages && d.unreadablePages.length > 0)
  );

  steps.push({
    id: "step-preserve-evidence",
    priority: "immediate",
    category: "preserve_evidence",
    title: "Preserve all original records and communications",
    whyItMatters:
      "Courts and opposing counsel may require native digital files, email headers, or physical originals to authenticate exhibits.",
    checklist: [
      "Keep all original PDFs, emails, text messages, invoices, and contracts intact. Do not edit, rename, or delete originals.",
      "Save screenshots or exports of any portal messages, payment confirmations, or delivery receipts with visible timestamps.",
      ...(problemDocs.length > 0
        ? [
            `Re-scan or locate clearer originals for: ${problemDocs
              .slice(0, 3)
              .map((d) => d.filename)
              .join(", ")}.`,
          ]
        : []),
    ],
    completed: false,
  });

  if (role === "undetermined" || (matter.clientRole && matter.clientRole.source !== "user")) {
    steps.push({
      id: "step-confirm-role",
      priority: "immediate",
      category: "counsel_prep",
      title: "Confirm your role in this dispute (Claimant vs. Respondent)",
      whyItMatters:
        "Whether you are pursuing payment/performance or defending against a claim changes your deadlines, burden of proof, and court forms.",
      checklist: [
        "Review the 'Client's side' indicator at the top of the workspace.",
        "Select Plaintiff / Claimant if you are seeking relief, or Defendant / Respondent if someone is demanding money or suing you.",
      ],
      completed: false,
    });
  }

  const pendingQs = questions.filter((q) => q.status === "pending");
  if (pendingQs.length > 0) {
    steps.push({
      id: "step-answer-questions",
      priority: "this_week",
      category: "documentation",
      title: `Answer ${pendingQs.length} open clarification question${pendingQs.length === 1 ? "" : "s"}`,
      whyItMatters:
        "Resolving factual gaps now prevents surprises during demand letters, mediation, or hearing testimony.",
      checklist: pendingQs.slice(0, 4).map((q) => q.question),
      completed: false,
    });
  }

  if (role === "defendant") {
    steps.push({
      id: "step-defendant-prep",
      priority: "this_week",
      category: "notice_cure",
      title: "Assemble proof of performance, payments, and any notice defects",
      whyItMatters:
        "Demonstrating timely delivery, partial payments, offsets, or the other side's failure to follow contractual notice rules can defeat or reduce the claim.",
      checklist: [
        "Gather bank statements, cancelled checks, wire confirmations, or credit memos showing any amounts already paid.",
        "Collect written communications showing you performed your obligations or raised timely objections.",
        ...(matter.curePeriodDays
          ? [
              `Check whether the opposing party sent written notice and allowed the full ${matter.curePeriodDays}-day cure period.`,
            ]
          : []),
      ],
      completed: false,
    });
  } else {
    steps.push({
      id: "step-plaintiff-notice-damages",
      priority: "this_week",
      category: "notice_cure",
      title:
        matter.curePeriodDays !== undefined
          ? `Verify ${matter.curePeriodDays}-day written notice & itemize damages`
          : "Verify formal demand notice & itemize total damages",
      whyItMatters:
        "Many contracts require written notice and an opportunity to cure before termination or suit, and courts require an itemized damages breakdown.",
      checklist: [
        ...(matter.curePeriodDays !== undefined
          ? [
              `Locate proof of delivery (email read receipt, certified mail, courier tracking) for any written notice giving ${matter.curePeriodDays} days to cure.`,
            ]
          : [
              "Locate or prepare a clear written demand summarizing the breach, exact balance owed, and a reasonable response deadline.",
            ]),
        "Match each unpaid invoice or expense to a contract milestone, purchase order, or receipt.",
        ...(matter.liabilityCapCents !== undefined &&
        matter.claimedAmountCents !== undefined &&
        matter.liabilityCapCents < matter.claimedAmountCents
          ? [
              "Discuss the contract's liability cap with counsel, as it is lower than the currently claimed amount.",
            ]
          : []),
      ],
      completed: false,
    });
  }

  const missingElements = elements.filter((e) => e.status !== "supported");
  const unverifiedClientClaims = facts.filter(
    (f) => f.sourceType === "client_narrative" && f.verificationStatus === "client_claim_unverified"
  );

  if (missingElements.length > 0 || unverifiedClientClaims.length > 0) {
    steps.push({
      id: "step-fill-evidence-gaps",
      priority: "before_filing",
      category: "documentation",
      title: "Upload supporting records for disputed or unverified points",
      whyItMatters:
        "Document-backed facts carry far more weight than uncorroborated summaries in settlement talks and court hearings.",
      checklist: [
        ...missingElements
          .flatMap((e) => e.missingDetails)
          .slice(0, 3)
          .map((d) => `Locate & upload: ${d}`),
        ...(unverifiedClientClaims.length > 0
          ? [
              `Find emails, invoices, or signed addenda backing up the ${unverifiedClientClaims.length} client statement(s) that currently lack a document quote.`,
            ]
          : []),
      ],
      completed: false,
    });
  }

  const openContradictions = contradictions.filter((c) => !c.resolved);
  steps.push({
    id: "step-hearing-settlement-prep",
    priority: matter.venueOrArbitration ? "before_filing" : "ongoing",
    category: "settlement",
    title: "Confirm forum rules and avoid unreviewed direct admissions",
    whyItMatters:
      "Contractual arbitration or venue clauses control where a claim may be brought, and informal messages to the opposing party can be used as exhibits.",
    checklist: [
      ...(matter.venueOrArbitration
        ? [`Check the contract's forum/arbitration clause (${matter.venueOrArbitration}) before filing in court.`]
        : [
            `Verify filing thresholds and service rules in ${matter.jurisdiction || "your jurisdiction"} before submitting court forms.`,
          ]),
      ...(openContradictions.length > 0
        ? [
            `Review the ${openContradictions.length} flagged contradiction(s) with your attorney before sending any settlement proposal.`,
          ]
        : []),
      "Route substantive settlement offers or admissions through your attorney, or keep communications strictly factual and polite.",
    ],
    completed: false,
  });

  return steps;
}
