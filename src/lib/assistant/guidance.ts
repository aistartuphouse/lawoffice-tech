/*
 * What Steve should bring up next. Pure functions over records the reader may
 * already see, so Steve can never reveal more than the page around him does.
 */
import {
  currentDocuments,
  openTasks,
  requestAction,
  workStatusLabel,
} from "@/lib/client/case-story";
import { daysUntil, formatDay } from "@/lib/client/case-overview";
import type { AssistantState } from "@/lib/domain/account-services";
import type { MatterWorkspace, UserRole } from "@/lib/domain/types";

export type NoticeLevel = "standard" | "important" | "urgent";

export interface SteveNotice {
  key: string;
  /** The situation. When it changes, an acknowledged notice may return. */
  signature: string;
  level: NoticeLevel;
  text: string;
  dueDate?: string;
  caseTitle: string;
  matterId: string;
  /** The reader has seen it, though it may still need doing. */
  read?: boolean;
  /** Useful, but nobody is waiting for it, so it comes last and is never counted. */
  optional?: boolean;
  action: {
    label: string;
    target: "timeline" | "upload" | "question" | "messages" | "review" | "case";
    refId?: string;
  };
}

const RANK: Record<NoticeLevel, number> = { urgent: 0, important: 1, standard: 2 };

/** The most pressing first, and what is optional last. */
export const byUrgency = (a: SteveNotice, b: SteveNotice) =>
  Number(a.optional ?? false) - Number(b.optional ?? false) ||
  RANK[a.level] - RANK[b.level] ||
  (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999");

const place = (n: SteveNotice) => (n.optional ? 2 : n.key === "messages" ? 1 : 0);

/** For arriving: what has to be done, then new messages, then what can wait. */
export const byTodo = (a: SteveNotice, b: SteveNotice) => place(a) - place(b) || byUrgency(a, b);

export interface SteveQuestion {
  key: string;
  question: string;
  why: string;
  /** "upload" is finished by adding a file, or by saying there isn't one. */
  kind: "text" | "upload";
  /** Set when the legal team or the document review asked it. */
  clarificationId?: string;
  workItemId?: string;
}

/** Offered inside his panel when nothing is waiting: a question to ask him, or a first file. */
export interface SteveSuggestion {
  text: string;
  label: string;
  /** Asked in the reader's name. Without it, the button adds a file. */
  ask?: string;
}

export interface SteveGuidance {
  notices: SteveNotice[];
  /**
   * What to bring up when the reader arrives, most urgent first. Closing a
   * prompt doesn't get the thing done, so what was waved away is still here.
   */
  todos: SteveNotice[];
  /** Never empty, so his panel always has a place to start. */
  suggestions: SteveSuggestion[];
  question: SteveQuestion | null;
  answered: number;
  remaining: number;
  paused: boolean;
}

/** Asked once each, in this order, when nothing on the case answers them yet. */
const GUIDED: Array<
  SteveQuestion & { needed?: (ws: MatterWorkspace) => boolean }
> = [
  {
    key: "what-happened",
    question: "In your own words, what happened?",
    why: "Your account gives your legal team the order of events. Dates and names help most.",
    kind: "text",
    needed: (ws) => ws.matter.clientSummary.trim().length < 80,
  },
  {
    key: "goal",
    question: "What would a good result look like for you?",
    why: "Your goal shapes the options your legal team will look at first.",
    kind: "text",
  },
  {
    key: "agreement",
    question: "Do you have the signed agreement, or any written terms? Please upload them.",
    why: "The written terms usually decide what each side had to do.",
    kind: "upload",
    needed: (ws) => !ws.documents.some((d) => d.docKind === "contract"),
  },
  {
    key: "messages",
    question: "Do you have emails, texts or letters with the other side? Please upload them.",
    why: "Messages from the time show what each side knew and when.",
    kind: "upload",
    needed: (ws) => !ws.documents.some((d) => d.docKind === "correspondence"),
  },
  {
    key: "payments",
    question: "Do you have invoices, receipts or bank records for the money involved? Please upload them.",
    why: "Payment records show what is owed and how it adds up.",
    kind: "upload",
    needed: (ws) =>
      ws.matter.claimedAmountCents !== undefined &&
      !ws.documents.some((d) => d.docKind === "invoice_ledger"),
  },
  {
    key: "witnesses",
    question: "Who else saw or knows about what happened, and how do they know?",
    why: "Someone with first-hand knowledge can back up your account.",
    kind: "text",
  },
  {
    key: "contact",
    question: "Has the other side contacted you recently, or have you received anything from a court?",
    why: "Court papers and demands often start a deadline.",
    kind: "text",
  },
];

export function listQuestions(ws: MatterWorkspace): SteveQuestion[] {
  const answered = new Set((ws.clientStatements ?? []).map((s) => s.questionKey));
  return [
    ...ws.questions
      .filter((q) => q.status === "pending")
      .map((q): SteveQuestion => ({
        key: `clarification:${q.id}`,
        question: q.question,
        why: q.reason,
        kind: "text",
        clarificationId: q.id,
      })),
    ...(ws.workItems ?? [])
      .filter(
        (w) =>
          (w.status === "awaiting_client" || w.status === "pending" || w.status === "in_progress") &&
          ["interrogatories", "missing_documents", "questionnaire", "discovery", "signature"].includes(w.kind)
      )
      .map((w): SteveQuestion => ({
        key: `work:${w.id}`,
        question: w.title,
        why: w.detail || "Your legal team asked for this.",
        kind: requestAction(w) === "upload" ? "upload" : "text",
        workItemId: w.id,
      })),
    ...GUIDED.filter((q) => !answered.has(q.key) && (q.needed?.(ws) ?? true)).map(
      ({ needed: _needed, ...q }) => q
    ),
  ];
}

export function buildGuidance(
  ws: MatterWorkspace,
  options: {
    role: UserRole;
    state: AssistantState;
    unreadMessages?: number;
    now?: Date;
  }
): SteveGuidance {
  const { role, state, unreadMessages = 0, now = new Date() } = options;
  const isClient = role === "client";
  const matterId = ws.matter.id;
  const caseTitle = ws.matter.title;
  const notices: SteveNotice[] = [];

  const dates = (ws.deadlines ?? []).filter(
    (d) =>
      !d.completed &&
      d.suggestionStatus !== "declined" &&
      d.suggestionStatus !== "pending_review" &&
      (isClient || d.entryType !== "client_personal")
  );
  const seen = dates.map((d) => ({
    id: d.id,
    title: d.title,
    date: d.dueDate,
    official: d.entryType !== "client_personal",
  }));
  const { hardDeadlineDate, hardDeadlineReason } = ws.matter;
  if (hardDeadlineDate && !seen.some((d) => d.date === hardDeadlineDate)) {
    seen.push({
      id: "hard-deadline",
      title: hardDeadlineReason || "Deadline reported at intake",
      date: hardDeadlineDate,
      official: true,
    });
  }
  for (const d of seen) {
    const days = daysUntil(d.date, now);
    // Something months overdue is history, not news.
    if (days === null || days > 14 || days < -30) continue;
    const stage = days < 0 ? "overdue" : days <= 3 ? "imminent" : "near";
    const when =
      days < 0
        ? `was due ${formatDay(d.date, { now })}`
        : days === 0
          ? "is due today"
          : days === 1
            ? "is due tomorrow"
            : `is due ${formatDay(d.date, { now })}`;
    notices.push({
      key: `deadline:${d.id}`,
      signature: `${d.date}|${stage}`,
      level: d.official ? (stage === "near" ? "important" : "urgent") : "standard",
      text: `${d.title} ${when}.`,
      dueDate: d.date,
      caseTitle,
      matterId,
      action: { label: "Review deadline", target: "timeline", refId: d.id },
    });
  }

  for (const w of ws.workItems ?? []) {
    const label = workStatusLabel(w, now);
    if (w.status === "completed") continue;
    const mine = isClient ? w.status !== "awaiting_attorney" : w.status !== "awaiting_client";
    if (!mine) continue;
    notices.push({
      key: `work:${w.id}`,
      signature: `${w.status}|${w.dueDate ?? ""}|${label}`,
      level: label === "Overdue" ? "urgent" : isClient ? "important" : "standard",
      text: `${w.title}${/[.?!]$/.test(w.title) ? "" : "."}${w.dueDate ? ` Due ${formatDay(w.dueDate, { now })}.` : ""}`,
      dueDate: w.dueDate,
      caseTitle,
      matterId,
      action: isClient
        ? requestAction(w) === "upload"
          ? { label: "Upload a file", target: "upload", refId: w.id }
          : { label: "Answer now", target: "question", refId: w.id }
        : { label: "Open review", target: "review", refId: w.id },
    });
  }

  if (unreadMessages > 0) {
    notices.push({
      key: "messages",
      signature: String(unreadMessages),
      level: "important",
      text:
        unreadMessages === 1
          ? "You have a new message on this case."
          : `You have ${unreadMessages} new messages on this case.`,
      caseTitle,
      matterId,
      action: { label: "Read messages", target: "messages" },
    });
  }

  const skipped = new Set(state.skipped ?? []);
  const questions = isClient ? listQuestions(ws) : [];
  const question = state.paused
    ? null
    : questions.find((q) => !skipped.has(q.key)) ?? null;
  if (question) {
    notices.push({
      key: "question",
      signature: question.key,
      level: "standard",
      text: `I have a question: ${question.question}`,
      caseTitle,
      matterId,
      // Only a question someone asked about this case is a to-do. What the legal
      // team requested already has a notice of its own.
      optional: !question.clarificationId,
      action: { label: "Answer", target: "question", refId: question.key },
    });
  } else if (isClient && !state.paused && currentDocuments(ws).length === 0) {
    notices.push({
      key: "first-upload",
      signature: "empty",
      level: "standard",
      text: "Upload a document and I will start building your case summary.",
      caseTitle,
      matterId,
      optional: true,
      action: { label: "Upload a file", target: "upload" },
    });
  }

  const suggestions: SteveSuggestion[] =
    currentDocuments(ws).length === 0
      ? [
          {
            text: "There are no documents on this case yet. Upload one and I can answer questions about it.",
            label: "Upload a file",
          },
        ]
      : [
          {
            text: "Would you like a short summary of this case?",
            label: "Summarize it",
            ask: "Give me a short summary of this case.",
          },
          ...(seen.some((d) => (daysUntil(d.date, now) ?? -1) >= 0)
            ? [
                {
                  text: "Do you want to know which dates are coming up?",
                  label: "Show the dates",
                  ask: "Which dates and deadlines are coming up on this case?",
                },
              ]
            : []),
          isClient
            ? {
                text: "Do you want to know what could make your case stronger?",
                label: "Tell me",
                ask: "What is missing that could make my case stronger?",
              }
            : {
                text: "Do you want to know what is still missing on this case?",
                label: "Tell me",
                ask: "What evidence is weak or missing on this case?",
              },
        ];

  // The rest of the case's own to-do list: later dates, and things with no date.
  const covered = new Set(notices.map((n) => n.action.refId));
  const suggested = new Set(
    (ws.deadlines ?? []).filter((d) => d.suggestionStatus === "pending_review").map((d) => d.id)
  );
  const later = openTasks(ws, { audience: isClient ? "client" : "counsel", userId: "", now })
    .filter(
      (t) =>
        // Every request that is this reader's to do already has a notice.
        t.kind !== "request" &&
        !covered.has(t.sourceId) &&
        !(isClient && suggested.has(t.sourceId)) &&
        (!t.date || (daysUntil(t.date, now) ?? -1) >= 0)
    )
    .map((t): SteveNotice => ({
      key: `task:${t.key}`,
      signature: t.date,
      level: "standard",
      text: `${t.title}${/[.?!]$/.test(t.title) ? "" : "."}${t.date ? ` Due ${formatDay(t.date, { now })}.` : ""}`,
      dueDate: t.date || undefined,
      caseTitle,
      matterId,
      optional: true,
      action:
        t.action === "upload"
          ? { label: "Upload a file", target: "upload", refId: t.sourceId }
          : { label: "Show me", target: "timeline", refId: t.sourceId },
    }));

  const acknowledged = state.acknowledged ?? {};
  const marked = (n: SteveNotice) => ({ ...n, read: state.read?.[n.key] === n.signature });
  return {
    notices: notices
      .filter((n) => acknowledged[n.key] !== n.signature)
      .map(marked)
      .sort(byUrgency),
    todos: [...notices.filter((n) => !n.optional), ...later].map(marked).sort(byTodo),
    suggestions,
    question,
    answered:
      (ws.clientStatements ?? []).length +
      ws.questions.filter((q) => q.status === "answered").length,
    remaining: questions.length,
    paused: Boolean(state.paused),
  };
}
