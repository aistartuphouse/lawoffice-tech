/*
 * Steve's estimate of the likelihood of success, made without an attorney.
 *
 * The model never picks a number. For each point that has to be proved it says
 * which way the record leans and which findings show it. The checks and the
 * arithmetic below turn that into a percentage, so the same evidence always gives
 * the same answer, and copies of a filing change nothing. The method hasn't been
 * compared with real results: see docs/likelihood-of-success.md.
 */
import crypto from "node:crypto";
import { askLegalAi } from "@/lib/ai/gateway";
import { AiError } from "@/lib/ai/errors";
import { getMatterWorkspace } from "@/lib/domain/db";
import { getAiConfig, resolveEffectiveProvider } from "@/lib/domain/runtime-config";
import type { ClientRole, ExtractedFact, MatterWorkspace } from "@/lib/domain/types";
import { caseArtifact, readArtifact } from "@/lib/export/artifacts";
import { neutralizeBlockMarkers } from "@/lib/pipeline/extractor";

/** From strongly against the client to strongly for them. Null when nothing on file shows either. */
export type Lean = -2 | -1 | 0 | 1 | 2 | null;

export interface EstimatePoint {
  label: string;
  lean: Lean;
  missing: string[];
}

export interface LikelihoodEstimate {
  state: "ready" | "insufficient";
  percent?: number;
  points: EstimatePoint[];
}

const METHOD = "steve-estimate-v1";
const MAX_FACTS = 120;
const SCORE = { "-2": 10, "-1": 30, "0": 50, "1": 70, "2": 90 } as const;

const flat = (s: string) => s.toLowerCase().replace(/\W+/g, " ").trim();

/** Findings with a passage behind them. What someone only said doesn't count as proof. */
function usableFacts(ws: MatterWorkspace): ExtractedFact[] {
  const seen = new Set<string>();
  return ws.facts
    .filter((f) => {
      if (!f.anchor || f.anchor.matchConfidence === "none" || f.stale || f.verificationStatus === "attorney_rejected") return false;
      // The same passage filed or uploaded again is the same evidence.
      const passage = flat(f.anchor.verbatimQuote);
      if (seen.has(passage)) return false;
      seen.add(passage);
      return true;
    })
    .slice(0, MAX_FACTS);
}

/** Changes only when something the estimate rests on changes, or the model that weighs it. */
export function estimateVersion(ws: MatterWorkspace): string {
  const ai = getAiConfig();
  const parts = [
    METHOD,
    ai.ready ? ai.model : null,
    ws.matter.clientRole?.role,
    usableFacts(ws).map((f) => [f.id, f.title, f.summary, f.anchor!.verbatimQuote]).sort(),
    ws.elements.map((e) => [e.elementKey, e.label, e.missingDetails]).sort(),
    ws.contradictions.map((c) => [c.id, c.resolved, c.relatedFactIds]).sort(),
  ];
  return crypto.createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

interface RawPoint {
  point?: unknown;
  applies?: unknown;
  lean?: unknown;
  helpsClient?: unknown;
  hurtsClient?: unknown;
}

/** Keeps a lean only as far as the findings it names can carry it. */
export function checkedLean(raw: RawPoint, facts: Set<string>, disputed: Set<string>): Lean {
  const cited = (v: unknown) =>
    [...new Set(Array.isArray(v) ? v : [])].filter((id): id is string => typeof id === "string" && facts.has(id));
  const helps = cited(raw.helpsClient);
  const hurts = cited(raw.hurtsClient);
  if (helps.length + hurts.length === 0) return null;
  const said = typeof raw.lean === "number" && Number.isFinite(raw.lean) ? Math.round(raw.lean) : 0;
  const lean = Math.max(-2, Math.min(2, said));
  const behind = lean > 0 ? helps : hurts;
  if (lean === 0 || behind.length === 0) return 0;
  // Never "strongly" when the other side has something too, or the files disagree about it.
  const contested = (helps.length > 0 && hurts.length > 0) || behind.every((id) => disputed.has(id));
  return (contested ? Math.sign(lean) : lean) as Lean;
}

/**
 * Whoever brings the claim has to prove every part, so their weakest one counts
 * as much as all of them together. Whoever defends needs only one part to fail.
 */
export function likelihoodPercent(leans: Lean[], role: ClientRole): number | undefined {
  if (leans.filter((l) => l !== null).length < 2) return undefined;
  const unknown = role === "plaintiff" ? 35 : role === "defendant" ? 65 : 50;
  const scores = leans.map((l) => (l === null ? unknown : SCORE[`${l}`]));
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
  const decisive = role === "plaintiff" ? Math.min(...scores) : role === "defendant" ? Math.max(...scores) : mean;
  // To the nearest five: anything finer would claim more than this can know.
  return Math.min(95, Math.max(5, Math.round((mean + decisive) / 10) * 5));
}

function buildPrompt(ws: MatterWorkspace, facts: ExtractedFact[]): string {
  const clean = neutralizeBlockMarkers;
  const role = ws.matter.clientRole?.role ?? "undetermined";
  return `For each POINT below, weigh the two sides' evidence in this case and say which way the record leans.

The client is ${clean(ws.matter.clientName)}. The other side is ${clean(ws.matter.opposingParty)}.
${
  role === "defendant"
    ? "The other side brings the claim. A point helps the client when the record shows the other side can't prove it."
    : "The client brings the claim, unless the findings show otherwise. A point helps the client when the record proves it."
}

RULES
- Use only the FINDINGS. Name them by id. Don't use a finding that has nothing to do with the point.
- Look for what helps the other side as hard as for what helps the client.
- "lean" is a whole number: 2 clearly for the client, 1 somewhat, 0 evenly balanced, -1 somewhat against, -2 clearly against.
- How many findings or filings there are doesn't matter. What they show does. A statement by one side about itself is weak evidence.
- If no finding is about a point, leave both lists empty.
- "applies" is false only when the point can't matter in a case like this.
- Don't predict the result and don't give a percentage.

POINTS
${ws.elements.map((e) => `- point="${e.elementKey}" ${clean(e.label)}`).join("\n")}

FINDINGS
${facts
  .map((f) => `- id="${f.id}" [${f.sourceType}] ${clean(f.title)}: ${clean(f.summary.slice(0, 400))} Passage: "${clean(f.anchor!.verbatimQuote.slice(0, 300))}"`)
  .join("\n")}

FINDINGS THAT CONFLICT
${ws.contradictions.filter((c) => !c.resolved).map((c) => `- ${clean(c.title)}: ${clean(c.description)}`).join("\n") || "None."}

Return ONE valid JSON object:
{ "points": [{ "point": "the point's name exactly as given", "applies": true, "lean": 0, "helpsClient": ["finding id"], "hurtsClient": ["finding id"] }] }`;
}

async function weigh(ws: MatterWorkspace): Promise<LikelihoodEstimate> {
  const facts = usableFacts(ws);
  const nothing = (): LikelihoodEstimate => ({
    state: "insufficient",
    points: ws.elements.map((e) => ({ label: e.label, lean: null, missing: e.missingDetails })),
  });
  if (facts.length === 0 || ws.elements.length === 0) return nothing();

  const provider = resolveEffectiveProvider();
  if (provider === "deterministic") throw new AiError("config", "AI is not set up.", false);
  const raw = await askLegalAi<{ points?: RawPoint[] }>(provider, buildPrompt(ws, facts));
  if (!Array.isArray(raw?.points)) throw new AiError("bad_output", "The estimate had no points.", false);

  const ids = new Set(facts.map((f) => f.id));
  const disputed = new Set(ws.contradictions.filter((c) => !c.resolved).flatMap((c) => c.relatedFactIds));
  const answers = new Map(raw.points.map((p) => [String(p?.point), p]));
  const points = ws.elements.flatMap((e): EstimatePoint[] => {
    const answer = answers.get(e.elementKey);
    const lean = answer ? checkedLean(answer, ids, disputed) : null;
    if (answer?.applies === false && lean === null) return [];
    return [{ label: e.label, lean, missing: e.missingDetails }];
  });
  const percent = likelihoodPercent(points.map((p) => p.lean), ws.matter.clientRole?.role ?? "undetermined");
  return percent === undefined ? { state: "insufficient", points } : { state: "ready", percent, points };
}

const KEY = { kind: "likelihood", audience: "client" } as const;

/** One estimate for each case, the same for everyone on it, kept until its evidence changes. */
export async function estimateLikelihood(matterId: string): Promise<LikelihoodEstimate | null> {
  const ws = await getMatterWorkspace(matterId);
  if (!ws) return null;
  const { bytes } = await caseArtifact({
    ...KEY,
    ws,
    version: estimateVersion(ws),
    contentType: "application/json",
    waitMs: 240_000,
    make: async () => ({ bytes: Buffer.from(JSON.stringify(await weigh(ws))), keep: true }),
  });
  return JSON.parse(bytes.toString("utf8")) as LikelihoodEstimate;
}

/** The estimate already on the page, for Steve to explain. Never makes a new one. */
export async function savedEstimate(matterId: string): Promise<LikelihoodEstimate | null> {
  const ws = await getMatterWorkspace(matterId);
  const bytes = ws && (await readArtifact({ ...KEY, ws, version: estimateVersion(ws) }));
  return bytes ? (JSON.parse(bytes.toString("utf8")) as LikelihoodEstimate) : null;
}
