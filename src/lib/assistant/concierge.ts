import { asksForFile } from "./file-request";
import { askLegalAi } from "@/lib/ai/gateway";
import { ENGAGEMENT_NOTE, PLANS, PRICING_NOTE, SELF_HELP, formatPlanPrice } from "@/lib/billing/plans";
import { getSiteContact } from "@/lib/config/site";
import { listSupportRequests } from "@/lib/domain/account-services";
import { listDirectoryUsers, listUserCases } from "@/lib/domain/admin-users";
import { listInbox } from "@/lib/domain/case-activity";
import { listMatterQueue } from "@/lib/domain/db";
import { resolveEffectiveProvider } from "@/lib/domain/runtime-config";
import type { UserAccount } from "@/lib/domain/types";
import { formatDay } from "@/lib/client/case-overview";
import { neutralizeBlockMarkers } from "@/lib/pipeline/extractor";
import { ROLE_LABEL, adminHref } from "@/lib/admin/directory";

export interface ConciergeReply {
  text: string;
  links: Array<{ label: string; href: string; detail?: string }>;
}

/*
 * Steve away from a case. Lookups run the same permission-scoped queries as the
 * pages they link to, so an answer can only name what that person can open.
 */

const caseHref = (id: string) => `/portal?matter=${encodeURIComponent(id)}`;

async function findPeople(query: string) {
  const { users } = await listDirectoryUsers({ search: query, page: 1, pageSize: 6 });
  return users;
}

async function adminLookup(user: UserAccount, message: string): Promise<ConciergeReply | null> {
  const cases =
    /(?:cases?|matters?)\s+(?:that are\s+)?(?:assigned to|for|of|belonging to|handled by|with)\s+(.+?)[?.!]*$/i.exec(message);
  if (cases) {
    const people = await findPeople(cases[1]);
    if (people.length === 0) {
      return { text: `I couldn't find anyone named "${cases[1]}".`, links: [] };
    }
    if (people.length > 1) {
      return {
        text: `More than one account matches "${cases[1]}". Which one do you mean?`,
        links: people.map((p) => ({
          label: p.fullName,
          detail: `${ROLE_LABEL[p.role]}, ${p.email}`,
          href: adminHref({ view: "user", userId: p.id }),
        })),
      };
    }
    const [person] = people;
    const page = await listUserCases(person.id, { page: 1, pageSize: 10 });
    return {
      text:
        page.total === 0
          ? `${person.fullName} isn't on any case.`
          : `${person.fullName} is on ${page.total === 1 ? "1 case" : `${page.total} cases`}.${page.total > page.cases.length ? ` Here are the ${page.cases.length} most recent.` : ""}`,
      links: [
        ...page.cases.map((c) => ({
          label: c.title,
          detail: c.docketNumber,
          href: adminHref({ view: "case", matterId: c.id, userId: person.id }),
        })),
        { label: `Open ${person.fullName}'s profile`, href: adminHref({ view: "user", userId: person.id }) },
      ],
    };
  }
  const person = /(?:find|look up|search for|open|show)(?: me)?(?: the)?(?: user| account| profile| person| client| attorney)?(?: for| of| named)?\s+(.+?)[?.!]*$/i.exec(message);
  if (person && !/\b(cases?|deadlines?|messages?|requests?)\b/i.test(person[1])) {
    const people = await findPeople(person[1]);
    if (people.length) {
      return {
        text: people.length === 1 ? "Here is the account." : `${people.length} accounts match.`,
        links: people.map((p) => ({
          label: p.fullName,
          detail: `${ROLE_LABEL[p.role]}, ${p.email}`,
          href: adminHref({ view: "user", userId: p.id }),
        })),
      };
    }
  }
  if (/\bsupport|contact requests?|help desk\b/i.test(message)) {
    const open = (await listSupportRequests()).filter((r) => r.status === "open");
    return {
      text: open.length === 1 ? "1 contact request is open." : `${open.length} contact requests are open.`,
      links: [{ label: "Open Support", href: adminHref({ view: "tool", tool: "support" }) }],
    };
  }
  if (/\baudit|security log|who changed\b/i.test(message)) {
    return {
      text: "Every administrator action is in the security audit log.",
      links: [{ label: "Open Security Audit Log", href: adminHref({ view: "tool", tool: "security" }) }],
    };
  }
  return null;
}

async function caseLookup(user: UserAccount, message: string): Promise<ConciergeReply | null> {
  if (/\bmessages?|inbox|unread\b/i.test(message)) {
    const unread = (await listInbox(user.id)).filter((t) => t.unread > 0);
    return {
      text: unread.length
        ? `You have unread messages on ${unread.length === 1 ? "1 case" : `${unread.length} cases`}.`
        : "You have no unread messages.",
      links: unread.map((t) => ({ label: t.caseTitle, href: caseHref(t.matterId) })),
    };
  }
  const wantsDates = /\bdeadlines?|due|coming up|calendar|this week|dates?\b/i.test(message);
  const wantsCases = /\bcases?|matters?|clients?\b/i.test(message);
  if (!wantsDates && !wantsCases) return null;
  const queue = await listMatterQueue(user);
  if (wantsDates) {
    const dated = queue
      .filter((q) => q.nextDeadlineDate)
      .sort((a, b) => a.nextDeadlineDate!.localeCompare(b.nextDeadlineDate!))
      .slice(0, 6);
    return {
      text: dated.length ? "These are the next dates on your cases." : "No upcoming dates are on file.",
      links: dated.map((q) => ({
        label: q.matter.title,
        detail: formatDay(q.nextDeadlineDate!, { alwaysYear: true }),
        href: caseHref(q.matter.id),
      })),
    };
  }
  const words = message
    .toLowerCase()
    .replace(/[^\p{L}\d\s-]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !/^(the|and|for|with|cases?|matters?|clients?|find|show|open|list|all|what|are|have|which|where|how|many|does|start|new)$/.test(w));
  const named = words.length
    ? queue.filter((q) => {
        const hay = [q.matter.title, q.matter.clientName, q.matter.docketNumber, ...(q.clients ?? []).map((c) => c.fullName)]
          .join(" ")
          .toLowerCase();
        return words.every((w) => hay.includes(w));
      })
    : queue;
  if (/\b(start|new|open a|create)\b/i.test(message)) return null;
  if (named.length === 0) return null;
  return {
    text: words.length
      ? `${named.length === 1 ? "1 case matches" : `${named.length} cases match`}.`
      : `You have ${named.length === 1 ? "1 case" : `${named.length} cases`}.`,
    links: named.slice(0, 8).map((q) => ({
      label: q.matter.title,
      detail: q.matter.docketNumber,
      href: caseHref(q.matter.id),
    })),
  };
}

function priceList(): string {
  return [
    `Level 1, ${SELF_HELP.name}: ${SELF_HELP.price}. ${SELF_HELP.note}`,
    ...PLANS.map((p) => `Level ${p.level}, ${p.name}: ${formatPlanPrice(p)} per month. ${p.summary}`),
  ].join("\n");
}

function knownAnswer(user: UserAccount | null, message: string): ConciergeReply | null {
  const contact = getSiteContact();
  const q = message.toLowerCase();
  const startLink = user
    ? { label: "Start a new case", href: "/portal?new=case" }
    : { label: "Start your case", href: "/start" };
  if (user && asksForFile(message)) {
    return {
      text: "Open the case first and ask me there. I can make summaries, timelines, letters, lists and calendars from what is on the case, and send them to you as a PDF, Word document or spreadsheet.",
      links: [{ label: "Go to my cases", href: "/portal" }],
    };
  }
  if (/\b(price|prices|pricing|cost|costs|fee|fees|plan|plans|how much|hire|lawyer|attorney)\b/.test(q) && !/cases?|clients?/.test(q)) {
    return {
      text: `${priceList()}\n\n${PRICING_NOTE}\n${ENGAGEMENT_NOTE}\nNothing is charged, and no attorney is contacted, until you choose a service and confirm it.`,
      links: [{ label: "See pricing", href: "/#pricing" }],
    };
  }
  if (/\b(human|person|support|help me|phone|call|email|contact|agent|representative)\b/.test(q)) {
    return {
      text: `You can reach a person at ${contact.email}${contact.phone ? ` or ${contact.phone}` : ""}. The Contact button at the bottom of every page sends us a message too.`,
      links: [{ label: `Email ${contact.email}`, href: `mailto:${contact.email}` }],
    };
  }
  if (/\b(start|new case|begin|sign up|get started|open a case)\b/.test(q)) {
    return {
      text: "To start a case, tell us who is involved and what happened, then upload what you have. I will read it and build your case summary.",
      links: [startLink],
    };
  }
  if (/\b(password|email address|billing|payment method|cancel|subscription|account|settings|profile)\b/.test(q)) {
    return {
      text: user
        ? "Open the menu under your picture at the top right and choose Account Settings. Your name, email, address, phone, password and billing are there."
        : /\b(forgot|forgotten|lost|reset|remember)\b/.test(q)
          ? "On the sign-in page, choose Forgot password or Forgot email under the sign-in button."
          : "Sign in first, then open Account Settings from the menu under your picture.",
      links: user ? [] : [{ label: "Sign in", href: "/login" }],
    };
  }
  if (/\b(what (do|does|is|can)|how does|lawoffice|who are you|steve)\b/.test(q)) {
    return {
      text: "LawOffice.tech organizes your legal matter. You upload your documents, I find the facts and dates in them with a link to each source, and an attorney can step in when you want one. I am an AI assistant. I give legal information and I am not a lawyer.",
      links: [startLink],
    };
  }
  return null;
}

export async function answerGeneralQuestion(
  user: UserAccount | null,
  message: string
): Promise<ConciergeReply> {
  const lookup = user
    ? ((user.role === "admin" ? await adminLookup(user, message) : null) ??
      (await caseLookup(user, message)))
    : null;
  if (lookup) return lookup;
  const known = knownAnswer(user, message);
  if (known) return known;

  const provider = resolveEffectiveProvider();
  // Visitors get the answers above only: an open AI box on a public page is
  // both a cost and a way to get legal-sounding text without any case facts.
  if (user && provider !== "deterministic") {
    try {
      const raw = await askLegalAi<{ reply?: string }>(
        provider,
        `You are Steve, the AI assistant inside LawOffice.tech, talking with a signed-in ${user.role}. No case is open. Answer questions about using the product or general legal terms in at most 90 words. If the answer depends on a case, ask them to open the case first.

PRODUCT FACTS:
${priceList()}
${PRICING_NOTE}
Support: ${getSiteContact().email}

[USER_MESSAGE]
${neutralizeBlockMarkers(message)}
[/USER_MESSAGE]

Return JSON: { "reply": "..." }`
      );
      const text = String(raw.reply ?? "").trim();
      if (text) return { text, links: [] };
    } catch (err) {
      console.error("[assistant] general reply failed:", err);
    }
  }
  return {
    text: user
      ? user.role === "admin"
        ? "I can find people and cases, show upcoming dates, and open the audit log or support requests. For example: Find the cases assigned to Amanda Todd."
        : "I can find your cases, dates and messages, and explain services and settings. For questions about one case, open it and ask me there."
      : "I can explain what LawOffice.tech does, what it costs and how to start a case.",
    links: [],
  };
}
