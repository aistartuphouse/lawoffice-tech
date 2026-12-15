import type {
  DocumentPage,
  SourceQuoteAnchor,
  UncertainLineWarning,
  UploadedDocument,
} from "@/lib/domain/types";

function words(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .split(/\s+/)
    // Ignore surrounding punctuation so `$25,000.` still matches `$25,000`.
    .map((w) => w.replace(/^[^\p{L}\p{N}$]+|[^\p{L}\p{N}%]+$/gu, ""))
    .filter(Boolean);
}

/**
 * True when a quote overlaps any passage the scan flagged as possibly misread,
 * or contains an "[illegible]" marker. Overlap means the quote contains the
 * flagged passage, sits inside it, or shares any run of 3 consecutive words
 * with it (2 for short passages).
 */
export function quoteTouchesUncertainText(
  quote: string,
  segments?: UncertainLineWarning[]
): boolean {
  if (/\[illegible\]/i.test(quote)) return true;
  if (!segments || segments.length === 0) return false;
  const q = words(quote);
  if (q.length === 0) return false;
  const qText = ` ${q.join(" ")} `;
  for (const seg of segments) {
    const s = words(seg.snippet);
    if (s.length === 0) continue;
    const sText = ` ${s.join(" ")} `;
    if (qText.includes(sText) || sText.includes(qText)) return true;
    const n = Math.min(3, s.length, q.length);
    if (n < 2 && s.length > 1) continue;
    for (let i = 0; i + n <= s.length; i++) {
      if (qText.includes(` ${s.slice(i, i + n).join(" ")} `)) return true;
    }
  }
  return false;
}

interface NormalizedWithMap {
  normalized: string;
  indexMap: number[];
}

function buildNormalizedMap(raw: string): NormalizedWithMap {
  let normalized = "";
  const indexMap: number[] = [];
  let prevSpace = true;

  for (let i = 0; i < raw.length; i++) {
    let ch = raw[i];
    if (ch === "“" || ch === "”") ch = '"';
    else if (ch === "‘" || ch === "’") ch = "'";
    else if (ch === "–" || ch === "—") ch = "-";

    if (/\s/.test(ch)) {
      if (!prevSpace) {
        normalized += " ";
        indexMap.push(i);
        prevSpace = true;
      }
    } else {
      normalized += ch.toLowerCase();
      indexMap.push(i);
      prevSpace = false;
    }
  }

  if (normalized.endsWith(" ")) {
    normalized = normalized.slice(0, -1);
    indexMap.pop();
  }

  return { normalized, indexMap };
}

function normalizeQuery(q: string): string {
  return q
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function findQuoteOnPage(
  pageText: string,
  quote: string
): { charStart: number; charEnd: number; matchConfidence: "exact" | "normalized" } | null {
  const trimmed = quote.trim();
  if (!trimmed || trimmed.length < 6) return null;

  // 1. Exact substring match
  const exactIdx = pageText.indexOf(trimmed);
  if (exactIdx !== -1) {
    return {
      charStart: exactIdx,
      charEnd: exactIdx + trimmed.length,
      matchConfidence: "exact",
    };
  }

  // 2. Normalized whitespace/punctuation/case-insensitive alignment mapped back to original chars
  const { normalized, indexMap } = buildNormalizedMap(pageText);
  const normQuery = normalizeQuery(trimmed);
  if (normQuery.length < 6) return null;

  const normIdx = normalized.indexOf(normQuery);
  if (normIdx !== -1) {
    const charStart = indexMap[normIdx] ?? 0;
    const endNormIdx = Math.min(normIdx + normQuery.length - 1, indexMap.length - 1);
    const charEnd = (indexMap[endNormIdx] ?? charStart) + 1;
    return {
      charStart,
      charEnd,
      matchConfidence: "normalized",
    };
  }

  // 3. Ellipsis split: if AI returned "start phrase ... end phrase", verify substantial anchor chunk
  if (trimmed.includes("...")) {
    const parts = trimmed
      .split("...")
      .map((s) => normalizeQuery(s))
      .filter((s) => s.length >= 16);
    if (parts.length > 0) {
      const pIdx = normalized.indexOf(parts[0]);
      if (pIdx !== -1) {
        const charStart = indexMap[pIdx] ?? 0;
        const endNormIdx = Math.min(pIdx + parts[0].length - 1, indexMap.length - 1);
        const charEnd = (indexMap[endNormIdx] ?? charStart) + 1;
        return {
          charStart,
          charEnd,
          matchConfidence: "normalized",
        };
      }
    }
  }

  return null;
}

export function verifyQuoteAnchor(
  params: {
    documentId: string;
    documentName?: string;
    preferredPage?: number;
    verbatimQuote: string;
  },
  documents: UploadedDocument[],
  pagesByDocument: Record<string, DocumentPage[]>
): SourceQuoteAnchor {
  const doc =
    documents.find((d) => d.id === params.documentId) ||
    documents.find(
      (d) =>
        params.documentName &&
        d.filename.toLowerCase() === params.documentName.toLowerCase()
    );

  if (!doc) {
    return {
      documentId: params.documentId,
      documentName: params.documentName || "Unknown Document",
      pageNumber: params.preferredPage || 1,
      verbatimQuote: params.verbatimQuote,
      charStart: -1,
      charEnd: -1,
      matchConfidence: "none",
    };
  }

  const docPages = pagesByDocument[doc.id] || [];
  const orderedPages = [...docPages].sort((a, b) => {
    if (a.pageNumber === params.preferredPage) return -1;
    if (b.pageNumber === params.preferredPage) return 1;
    return a.pageNumber - b.pageNumber;
  });

  for (const page of orderedPages) {
    // Text kept from an unreadable page is not reliable enough to verify against.
    if (page.readabilityStatus === "unreadable") continue;
    const match = findQuoteOnPage(page.textContent, params.verbatimQuote);
    if (match) {
      const exactSlice = page.textContent.slice(match.charStart, match.charEnd);
      return {
        documentId: doc.id,
        documentName: doc.filename,
        pageNumber: page.pageNumber,
        verbatimQuote: exactSlice || params.verbatimQuote,
        charStart: match.charStart,
        charEnd: match.charEnd,
        matchConfidence: match.matchConfidence,
      };
    }
  }

  return {
    documentId: doc.id,
    documentName: doc.filename,
    pageNumber: params.preferredPage || 1,
    verbatimQuote: params.verbatimQuote,
    charStart: -1,
    charEnd: -1,
    matchConfidence: "none",
  };
}
