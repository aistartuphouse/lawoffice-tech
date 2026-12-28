/*
 * Published court opinions from CourtListener, the free database run by the
 * nonprofit Free Law Project. Searches leave this app, so nothing that
 * identifies a client or a case may be part of one.
 */

export const COURTLISTENER = "https://www.courtlistener.com";
const TIMEOUT_MS = 10_000;
const KEEP_MS = 24 * 60 * 60_000;
const MAX_RESULTS = 5;

export interface CourtOpinion {
  name: string;
  citation: string;
  court: string;
  year: string;
  url: string;
  excerpt: string;
}

interface SearchResponse {
  results?: Array<{
    caseName?: string;
    citation?: string[];
    court?: string;
    court_citation_string?: string;
    dateFiled?: string | null;
    absolute_url?: string;
    opinions?: Array<{ snippet?: string }>;
  }>;
}

const token = () => process.env.COURTLISTENER_API_TOKEN?.trim() || "";
export const caseLawConnected = () => token() !== "";

/** A question about what courts have said, rather than about this case's own records. */
export const asksForCaseLaw = (message: string) =>
  /\b(?:case ?law|precedents?|legal (?:authority|authorities|research)|(?:supporting|controlling|binding) authorit(?:y|ies)|court (?:decisions?|opinions?|rulings?|cases)|courts? (?:have |has )?(?:held|ruled|decided)|cases (?:on|about|where|that|supporting))\b/i.test(
    message
  );

/** Drops the case's names, email addresses and anything with a number from a search. */
export function withoutCaseDetails(query: string, names: Array<string | undefined>): string {
  const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const known = new Set(names.flatMap((n) => words(n ?? "")).filter((w) => w.length > 2));
  return words(query.replace(/\S+@\S+|\$?\d[\d,.]*/g, " "))
    .filter((w) => !known.has(w) && !/\d/.test(w))
    .slice(0, 25)
    .join(" ");
}

const plain = (html: string) =>
  html
    .replace(/<[^>]*>/g, "")
    .replace(/&(?:quot|#34);/g, '"')
    .replace(/&(?:#39|#x27|apos);/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

// A free account may make 5 requests a minute, 50 an hour and 125 a day.
const recent = new Map<string, { at: number; found: CourtOpinion[] }>();

/** Published opinions for a search. Throws when the database can't be reached. */
export async function searchCaseLaw(query: string): Promise<CourtOpinion[]> {
  const saved = recent.get(query);
  if (saved && Date.now() - saved.at < KEEP_MS) return saved.found;

  const search = new URLSearchParams({ type: "o", semantic: "true", highlight: "on", q: query });
  const res = await fetch(`${COURTLISTENER}/api/rest/v4/search/?${search}`, {
    headers: { Authorization: `Token ${token()}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`CourtListener answered ${res.status}.`);
  const data = (await res.json()) as SearchResponse;

  const found = (data.results ?? [])
    .flatMap((r): CourtOpinion[] => {
      const citation = r.citation?.[0];
      // An opinion nobody can look up in a reporter is no use as authority.
      if (!r.caseName || !citation || !/^\/opinion\/[\w/-]+$/.test(r.absolute_url ?? "")) return [];
      return [
        {
          name: plain(r.caseName),
          citation,
          court: r.court_citation_string || r.court || "",
          year: r.dateFiled?.slice(0, 4) ?? "",
          url: COURTLISTENER + r.absolute_url,
          excerpt: plain((r.opinions ?? []).map((o) => o.snippet ?? "").join(" ")).slice(0, 1500),
        },
      ];
    })
    .slice(0, MAX_RESULTS);

  if (recent.size >= 200) recent.delete(recent.keys().next().value!);
  recent.set(query, { at: Date.now(), found });
  return found;
}

export const formatOpinion = (o: CourtOpinion) =>
  `${o.name}, ${o.citation} (${[o.court, o.year].filter(Boolean).join(" ")})`;
