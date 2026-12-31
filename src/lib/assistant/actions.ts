import crypto from "node:crypto";
import { currentDocuments } from "@/lib/client/case-story";
import { readEventDate } from "@/lib/domain/timeline-input";
import type { MatterWorkspace, SteveAction, UserRole } from "@/lib/domain/types";
import { findUnsupported, type Material } from "@/lib/evidence/claims";
import { describeEventDate, findDates } from "@/lib/evidence/dates";

/*
 * Things Steve can do on a case. He only ever proposes: the person sees exactly
 * what will be saved, deleted or sent and confirms it. Confirming goes through
 * the same addresses the page itself uses, so the same permission checks, limits
 * and records apply whoever asks.
 */

interface Person {
  id: string;
  role: UserRole;
}

export interface Proposal {
  /** What Steve says with it, or his one question when something is missing. */
  text: string;
  actions: SteveAction[];
}

const clip = (s: unknown, max: number) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "");
const plain = (s: string) => s.toLowerCase().replace(/\.\w{2,4}$/, "").replace(/[^a-z0-9]+/g, " ").trim();
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const make = (kind: SteveAction["kind"], label: string, summary: string, fields: SteveAction["fields"]): SteveAction => ({
  id: crypto.randomUUID(),
  kind,
  label,
  summary,
  fields,
});

/** Files named in the message, longest name first so "Invoice 12" isn't taken for "Invoice 1". */
function namedFiles(ws: MatterWorkspace, message: string) {
  const text = ` ${plain(message)} `;
  const hits = currentDocuments(ws).filter((d) => {
    const name = plain(d.filename);
    return name.length > 2 && text.includes(` ${name} `);
  });
  return hits.filter((d) => !hits.some((o) => o !== d && plain(o.filename).length > plain(d.filename).length && plain(o.filename).includes(plain(d.filename))));
}

/** Events and findings named in the message. */
function namedEvents(ws: MatterWorkspace, message: string) {
  const text = ` ${plain(message)} `;
  const named = (title: string) => plain(title).length > 3 && text.includes(` ${plain(title)} `);
  return [
    ...(ws.timelineEntries ?? [])
      .filter((e) => e.kind === "event" && e.status !== "declined" && named(e.title))
      .map((entry) => ({ entry, title: entry.title })),
    ...ws.facts.filter((f) => f.verificationStatus !== "attorney_rejected" && named(f.title)).map((fact) => ({ fact, title: fact.title })),
  ];
}

const mayChange = (e: { createdByUserId: string }, who: Person) => who.role !== "client" || e.createdByUserId === who.id;

function deleteFile(ws: MatterWorkspace, who: Person, message: string): Proposal | null {
  const files = namedFiles(ws, message);
  if (files.length === 0) return { text: "Which file should I delete? Give me its name as it appears in the file list.", actions: [] };
  const mine = files.filter((d) => who.role !== "client" || d.uploadedByUserId === who.id);
  if (mine.length === 0) {
    return {
      text: `You can delete only files you uploaded. I can ask your legal team to remove ${files[0].filename}.`,
      actions: [emailTeam(who, `Please remove this file from the case: ${files[0].filename}`)],
    };
  }
  return {
    text:
      mine.length === 1
        ? "Check this is the right file. Facts that rest on it will lose their source, and any request it answered opens again. Your legal team can bring it back."
        : "More than one file matches. Delete only the one you mean.",
    actions: mine.slice(0, 3).map((d) => make("delete_file", "Delete file", d.filename, { docId: d.id })),
  };
}

function emailTeam(who: Person, text: string): SteveAction {
  return who.role === "client"
    ? make("email_team", "Send to my legal team", text, { text })
    : make("email_team", "Send to the team on this case", text, { text });
}

function addEvent(message: string): Proposal {
  const dates = findDates(message);
  if (dates.length !== 1) {
    return {
      text: dates.length ? "Which one date did it happen on? Give me one event at a time." : "When did it happen? A year or a month is fine if you don't know the day.",
      actions: [],
    };
  }
  const date = readEventDate(dates[0].text);
  const title = clip(
    message
      .replace(dates[0].text, " ")
      .replace(/^\s*(?:please\s+|can you\s+|could you\s+)*(?:add|put|record|log|include)\b/i, " ")
      .replace(/\b(?:an? )?(?:new )?(?:event|entry|milestone)\b/i, " ")
      .replace(/\b(?:to|on|in|onto)\s+(?:the|my|our)\s+(?:case\s+)?timeline\b/i, " ")
      .replace(/\b(?:that|on|in|for|dated)\s*(?=[\s:,.-]*$)/i, " ")
      .replace(/^[\s:,.-]+(?:that\s+)?|[\s:,.-]+$/g, "")
      .replace(/^(?:(?:that|on|in|for)\b[\s:,.-]*)+/i, ""),
    160
  );
  if (!date?.eventDate || title.length < 3) {
    return { text: "What happened? Give me one short line, with the date.", actions: [] };
  }
  return { text: "Here is what I will add. It shows as your account until a document backs it up.", actions: [eventAction(title, "", date)] };
}

function eventAction(title: string, description: string, date: { eventDate?: string; dateText?: string }): SteveAction {
  return make("timeline_add", "Add to timeline", `${describeEventDate(date.eventDate, date.dateText)}: ${sentence(title)}`, {
    title: sentence(title),
    description,
    eventDate: date.dateText ?? date.eventDate ?? "",
  });
}

/** A new date for something already on the timeline. */
function changeDate(ws: MatterWorkspace, who: Person, message: string): Proposal {
  const events = namedEvents(ws, message);
  const to = /\bto\b(?!.*\bto\b)(.*)$/i.exec(message)?.[1] ?? "";
  const date = to ? readEventDate(findDates(to)[0]?.text) : null;
  if (events.length === 0) return { text: "Which event should I change? Give me its title as it appears on the timeline.", actions: [] };
  if (events.length > 1) return { text: "More than one entry matches. Open the one you mean on the timeline and choose Edit.", actions: [] };
  if (!date?.eventDate) return { text: "What should the date be? A year or a month is fine if you don't know the day.", actions: [] };
  const [event] = events;
  const when = describeEventDate(date.eventDate, date.dateText);
  const fields = { eventDate: date.dateText ?? date.eventDate, title: event.title };
  if ("entry" in event && event.entry && mayChange(event.entry, who)) {
    const { entry } = event;
    return {
      text: "Here is the change. The earlier version is kept with it.",
      actions: [
        make("timeline_edit", "Save change", `${event.title}: ${describeEventDate(entry.eventDate, entry.dateText)} becomes ${when}`, {
          ...fields,
          entryId: entry.id,
          description: entry.description,
          version: String(entry.version),
        }),
      ],
    };
  }
  if ("fact" in event && event.fact) {
    const { fact } = event;
    return {
      text: "This came from a document, so your correction is saved beside it for the legal team to check.",
      actions: [
        make("fact_correction", "Send correction", `${event.title}: ${describeEventDate(fact.eventDate, fact.dateText)} should be ${when}`, {
          ...fields,
          factId: fact.id,
          description: "",
        }),
      ],
    };
  }
  return { text: "Your legal team added that entry. I can ask them to change it.", actions: [emailTeam(who, clip(message, 1000))] };
}

function removeEvent(ws: MatterWorkspace, who: Person, message: string): Proposal {
  const events = namedEvents(ws, message);
  if (events.length === 0) return { text: "Which event should I remove? Give me its title as it appears on the timeline.", actions: [] };
  const entries = events.flatMap((e) =>
    "entry" in e && e.entry && mayChange(e.entry, who) && (who.role !== "client" || e.entry.status === "pending_review") ? [e.entry] : []
  );
  if (entries.length === 0) {
    return {
      text: "That entry came from a document, or your legal team already checked it, so they decide whether it goes. I can ask them.",
      actions: [emailTeam(who, clip(message, 1000))],
    };
  }
  return {
    text: "Check this is the right entry.",
    actions: entries
      .slice(0, 3)
      .map((e) => make("timeline_remove", "Remove entry", `${describeEventDate(e.eventDate, e.dateText)}: ${e.title}`, { entryId: e.id })),
  };
}

const after = (message: string, words: RegExp) => clip(message.replace(words, "").replace(/^[\s:,.-]+/, ""), 2000);

/** Plain requests, understood without the AI service. Null when this isn't one. */
export function requestedAction(ws: MatterWorkspace, who: Person, message: string): Proposal | null {
  const text = message.trim();
  const polite = "^\\s*(?:please\\s+|can you\\s+|could you\\s+|i (?:want|need|would like) (?:you )?to\\s+)*";
  const starts = (words: string) => new RegExp(polite + words, "i");
  if (starts("(?:delete|remove|erase)\\b").test(text)) {
    if (/\b(?:event|entry|timeline|milestone)\b/i.test(text)) return removeEvent(ws, who, text);
    if (/\b(?:files?|documents?|uploads?|pdf)\b/i.test(text) || namedFiles(ws, text).length) return deleteFile(ws, who, text);
    return null;
  }
  if (starts("(?:add|put|record|log|include)\\b").test(text) && /\btimeline\b/i.test(text)) return addEvent(text);
  if (starts("(?:change|correct|fix|update|move)\\b").test(text) && /\bdate\b|\btimeline\b/i.test(text) && /\bto\b/i.test(text)) {
    return changeDate(ws, who, text);
  }
  const mail = starts("(?:e-?mail|message|tell|notify|write to)\\s+(?:my |the |our )?(?:legal |case )?(?:team|attorneys?|lawyers?|firm)\\b(?:\\s+(?:that|saying|to say))?");
  if (mail.test(text)) {
    const body = after(text, mail);
    return body.length < 3
      ? { text: "What should the message say?", actions: [] }
      : { text: "Here is the message. I will send it when you confirm.", actions: [emailTeam(who, sentence(body))] };
  }
  const flag = starts("(?:raise |add |report )?(?:a )?(?:red )?flag\\b(?:\\s+(?:that|this|for|about|up))?");
  if (flag.test(text)) {
    const body = after(text, flag);
    return body.length < 3
      ? { text: "What is the concern? One or two sentences is enough.", actions: [] }
      : {
          text: "Here is the red flag. An attorney will see it with the case.",
          actions: [make("red_flag", "Raise red flag", sentence(body), { text: sentence(body) })],
        };
  }
  const refer = starts("(?:refer|escalate|hand|pass|send)\\s+(?:this|it|my case|the case|me)?\\s*(?:over )?to\\s+(?:an?|my|the)\\s+(?:attorney|lawyer|legal team|firm)\\b(?:\\s+(?:because|about|for))?");
  if (refer.test(text)) {
    const reason = after(text, refer) || "Asked for an attorney to look at this case.";
    return {
      text: "I will ask an attorney on this case to look at it.",
      actions: [make("referral", "Ask an attorney", sentence(reason), { text: sentence(reason) })],
    };
  }
  if (starts("(?:upload|attach|add)\\b").test(text) && /\b(?:files?|documents?|records?|photos?|pdf|statements?|emails?)\b/i.test(text)) {
    return { text: "Choose the file and I will read it and file it with this case.", actions: [make("upload", "Choose a file", "Upload a file to this case", {})] };
  }
  const describe = /^\s*(?:please\s+)?describe\s+(.+?)\s+as\s+(.+)$/is.exec(text);
  if (describe) {
    const files = namedFiles(ws, describe[1]);
    if (files.length === 1) {
      const words = sentence(clip(describe[2], 1000));
      return { text: "Here is the new description.", actions: [make("describe_file", "Save description", `${files[0].filename}: ${words}`, { docId: files[0].id, text: words })] };
    }
  }
  return null;
}

/** What the AI proposed, checked against the case. Anything it made up is dropped. */
export function readActions(raw: unknown, ws: MatterWorkspace, who: Person, material: Material): SteveAction[] {
  if (!Array.isArray(raw)) return [];
  const supported = (...parts: string[]) => findUnsupported(parts.join(". "), material).length === 0;
  const actions: SteveAction[] = [];
  for (const item of raw.slice(0, 3) as Array<Record<string, unknown>>) {
    const text = clip(item?.text, 2000);
    const title = clip(item?.title, 160);
    const date = readEventDate(item?.eventDate);
    const doc = currentDocuments(ws).find((d) => d.id === item?.documentId);
    const entry = ws.timelineEntries?.find((e) => e.id === item?.entryId);
    if (item?.kind === "timeline_add" && title && date?.eventDate && supported(title, text, date.dateText ?? date.eventDate)) {
      actions.push(eventAction(title, text, date));
    } else if (item?.kind === "timeline_edit" && entry && entry.kind === "event" && mayChange(entry, who) && date?.eventDate && supported(title, text, date.dateText ?? date.eventDate)) {
      const next = title || entry.title;
      actions.push(
        make("timeline_edit", "Save change", `${describeEventDate(date.eventDate, date.dateText)}: ${next}`, {
          entryId: entry.id,
          title: next,
          description: text || entry.description,
          eventDate: date.dateText ?? date.eventDate,
          version: String(entry.version),
        })
      );
    } else if (item?.kind === "delete_file" && doc && (who.role !== "client" || doc.uploadedByUserId === who.id)) {
      actions.push(make("delete_file", "Delete file", doc.filename, { docId: doc.id }));
    } else if (item?.kind === "describe_file" && doc && text && supported(text)) {
      actions.push(make("describe_file", "Save description", `${doc.filename}: ${text}`, { docId: doc.id, text: text.slice(0, 1000) }));
    } else if (item?.kind === "email_team" && text && supported(text)) actions.push(emailTeam(who, text));
    else if (item?.kind === "red_flag" && text && supported(text)) actions.push(make("red_flag", "Raise red flag", text, { text }));
    else if (item?.kind === "referral" && text && supported(text)) actions.push(make("referral", "Ask an attorney", text, { text }));
    else if (item?.kind === "upload") actions.push(make("upload", "Choose a file", "Upload a file to this case", {}));
  }
  return actions;
}
