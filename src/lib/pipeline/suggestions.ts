import { polishDeep } from "@/lib/ai/style";
import { listRequestUploads } from "@/lib/domain/case-activity";
import { getMatter, getMatterWorkspace, updateMatterFields } from "@/lib/domain/db";
import { resolveEffectiveProvider } from "@/lib/domain/runtime-config";
import { sourceVersion } from "@/lib/domain/source-version";
import type { ClientNextStep } from "@/lib/domain/types";
import { clientAnswers } from "@/lib/evidence/client-answers";
import { generateAiClientNextSteps, type LiveAiProvider } from "./extractor";

/**
 * What was ticked off stays so. A request someone already sent files for stays on
 * the list, so the files keep settling it even when Steve words the next one
 * differently.
 */
export function mergeSuggestions(
  next: ClientNextStep[],
  previous: ClientNextStep[],
  linked: Set<string>
): ClientNextStep[] {
  const done = new Set(previous.filter((s) => s.completed).map((s) => s.title.toLowerCase().trim()));
  const ids = new Set(next.map((s) => s.id));
  return [
    ...next.map((s) => ({ ...s, completed: done.has(s.title.toLowerCase().trim()) })),
    ...previous.filter((s) => !ids.has(s.id) && linked.has(`step-${s.id}`)),
  ];
}

/** Asks Steve again what would help, from the case as it is now and all the client has answered. */
export async function refreshSuggestions(matterId: string, provider: LiveAiProvider): Promise<ClientNextStep[] | null> {
  for (let attempt = 0; ; attempt++) {
    const ws = await getMatterWorkspace(matterId);
    if (!ws) return null;
    const next = polishDeep(await generateAiClientNextSteps(ws, provider));
    const latest = await getMatterWorkspace(matterId);
    if (!latest) return null;
    // The case changed while Steve was working, so this is about an older one.
    if (attempt === 0 && sourceVersion(latest) !== sourceVersion(ws)) continue;
    const linked = new Set((await listRequestUploads(matterId)).map((u) => u.key));
    const merged = mergeSuggestions(next, (await getMatter(matterId))?.clientNextSteps ?? [], linked);
    await updateMatterFields(matterId, { clientNextSteps: merged });
    return merged;
  }
}

/** People often answer several questions in a row. One request covers them all. */
const SETTLE_MS = 20_000;

/** Run in the background after an answer is saved. Never rejects: the answer itself is safe. */
export async function suggestAfterAnswer(matterId: string, waitMs = SETTLE_MS): Promise<void> {
  try {
    const provider = resolveEffectiveProvider();
    if (provider === "deterministic") return;
    const said = async () => {
      const ws = await getMatterWorkspace(matterId);
      return ws && JSON.stringify(clientAnswers(ws).map((a) => [a.question, a.answer]));
    };
    const before = await said();
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    // A later answer brings its own run.
    if (!before || (await said()) !== before) return;
    await refreshSuggestions(matterId, provider);
  } catch (err) {
    console.error(`[suggestions] Not refreshed after an answer on ${matterId}:`, err);
  }
}
