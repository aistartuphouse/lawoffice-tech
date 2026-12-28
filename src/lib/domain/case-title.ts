import type { Matter } from "./types";

/** Placeholder intake values mean "not known yet", not a real party or place. */
export function knownValue(value?: string): string | undefined {
  const v = value?.trim();
  if (!v || /^(to be determined|tbd|unknown|n\/?a|none)$/i.test(v)) return undefined;
  return /pending scan/i.test(v) ? undefined : v;
}

const ENTITY =
  /\b(inc|llc|l\.l\.c|llp|lp|ltd|corp|corporation|company|co|group|partners|partnership|trust|estate|bank|university|city|county|state|department|association|foundation|holdings|systems|services|solutions|media|properties|management|studio|agency|clinic|hospital|school|church|the|and|of)\b|[&\d]/i;

/** "Anderson" for a person, the full name for a business or a longer name. */
function partyName(name: string): string {
  const clean = name.replace(/\s+/g, " ").trim();
  const words = clean.replace(/,?\s+(jr|sr|ii|iii|iv|esq)\.?$/i, "").split(" ");
  if (ENTITY.test(clean) || words.length < 2 || words.length > 3) return clean;
  return words[words.length - 1];
}

function disputeName(disputeType: string): string {
  const type = knownValue(disputeType) ?? "Legal Matter";
  return /\b(dispute|claim|case|matter|action|appeal|review)$/i.test(type)
    ? type
    : `${type} Dispute`;
}

/** Titles the app once made up before it knew what the case was about. */
export function isPlaceholderTitle(title: string): boolean {
  return !knownValue(title) || /\u2014 (new )?case matter$/i.test(title.trim());
}

type TitleParts = Pick<Matter, "clientName" | "opposingParty" | "disputeType"> &
  Partial<Pick<Matter, "clientRole">>;

/** The name a case goes by until a person gives it one. */
export function caseTitle(matter: TitleParts): string {
  const opposing = knownValue(matter.opposingParty);
  const client = partyName(knownValue(matter.clientName) ?? "Client");
  if (!opposing) return `${client} ${disputeName(matter.disputeType)}`;
  const other = partyName(opposing);
  return matter.clientRole?.role === "defendant"
    ? `${other} v. ${client}`
    : `${client} v. ${other}`;
}
