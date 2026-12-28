import crypto from "node:crypto";
import { polishDeep } from "@/lib/ai/style";
import {
  addAuditEvent,
  addStageTiming,
  clearMatterAnalysisJob,
  getMatter,
  getMatterWorkspace,
  listContradictionsByMatter,
  listDocumentsByMatter,
  listFactsByMatter,
  listPagesByMatter,
  listQuestionsByMatter,
  replaceMatterAnalysis,
  setClientRoleAssessment,
  setSystemAlert,
  syncDerivedDeadlines,
  touchMatterAnalysisJob,
  updateDocumentDetails,
  updateMatterFields,
  upsertMatterAnalysisJob,
} from "@/lib/domain/db";
import { CLIENT_ROLE_LABELS } from "@/lib/domain/client-role-labels";
import { detectClientRole } from "./client-role";
import {
  enqueueMatterAnalysis,
  type AnalysisRunOutcome,
  type SetAnalysisPhase,
} from "@/lib/domain/analysis-jobs";
import { documentStatusLabel } from "@/lib/domain/document-status";
import { resolveEffectiveProvider } from "@/lib/domain/runtime-config";
import type { DocumentPage, MatterWorkspace, UploadedDocument } from "@/lib/domain/types";
import { ingestUploadedFile, type RawUploadFile } from "./ingest";
import {
  analyzeMatterWithAi,
  generateAiClientNextSteps,
  scanWorkingCopyWithAi,
  type LiveAiProvider,
} from "./extractor";
import {
  buildMatterUpdateForOpposingParty,
  detectOpposingParty,
  isPendingOpposingParty,
  parseOpposingPartyResponse,
} from "./opposing-party";
import { getAiRequestSettings } from "./ai-throttle";
import {
  carryOverHumanReview,
  stageAfterAnalysis,
  SYSTEM_ALERT_TITLES,
} from "./rerun-safety";

/**
 * Show a pipeline failure/pending alert while leaving the existing facts,
 * questions and attorney review in place.
 */
async function flagPipelineAlert(
  matterId: string,
  severity: "critical" | "warning",
  title: string,
  description: string
) {
  await setSystemAlert(
    {
      id: crypto.randomUUID(),
      matterId,
      severity,
      title,
      description,
      relatedFactIds: [],
      resolved: false,
    },
    SYSTEM_ALERT_TITLES
  );
}

export const CLIENT_ROLE_PHASE = "Working out which side of the dispute the client is on";

/**
 * Final analysis step: decide whether the client is the plaintiff or the
 * defendant. A side a person set by hand is never replaced, including one set
 * while this step was waiting on the AI. Failures are logged and swallowed: the
 * case analysis that already finished must not be lost over this step.
 */
async function assessClientRole(
  matterId: string,
  documents: UploadedDocument[],
  pagesByDocument: Record<string, DocumentPage[]>,
  onProgress: SetAnalysisPhase
) {
  const before = await getMatter(matterId);
  if (!before || before.clientRole?.source === "user") return;
  onProgress(CLIENT_ROLE_PHASE);
  try {
    const assessment = await detectClientRole(before, documents, pagesByDocument);
    const latest = await getMatter(matterId);
    if (!latest || latest.clientRole?.source === "user") return;
    await setClientRoleAssessment(matterId, assessment);
    await addAuditEvent(
      matterId,
      "ai_pipeline",
      "CLIENT_ROLE_DETECTED",
      `${assessment.source === "ai" ? "AI" : "Built-in rules"} assessed the client's side as ${CLIENT_ROLE_LABELS[assessment.role]} (${assessment.confidence} confidence) during analysis.`
    );
  } catch (err) {
    console.error(`[run-pipeline] Client side detection for matter ${matterId} failed:`, err);
  }
}

/**
 * Archive originals and prepare working copies. Fast: no AI calls.
 * Returns false if the matter doesn't exist.
 */
export async function ingestMatterUploads(
  matterId: string,
  files: RawUploadFile[],
  /** The document the first file is a newer version of. */
  replacesDocumentId?: string
): Promise<boolean> {
  if (!(await getMatter(matterId))) return false;

  if (files.length > 0) {
    for (const [i, f] of files.entries()) {
      const { document } = await ingestUploadedFile(matterId, f, true);
      if (i === 0 && replacesDocumentId) {
        await updateDocumentDetails(matterId, document.id, { replacesDocumentId });
      }
    }

    await addAuditEvent(
      matterId,
      "client",
      "FILES_UPLOADED",
      `Uploaded ${files.length} file(s); originals preserved unchanged.`
    );
  }
  return true;
}

/** Ingest and analyze in one blocking call (used by the sample case generator). */
export async function processMatterUploads(
  matterId: string,
  files: RawUploadFile[]
): Promise<MatterWorkspace | null> {
  const startedAt = Date.now();
  if (!(await ingestMatterUploads(matterId, files))) return null;
  return reanalyzeMatter(matterId, startedAt, false);
}

/**
 * Record an alert when automatic stall recovery stops after repeated timeouts
 * with no progress, so the user can retry individual files without wasting quota.
 */
export async function recordStalledAnalysisAbort(
  matterId: string
): Promise<void> {
  if (!(await getMatter(matterId))) return;
  await flagPipelineAlert(
    matterId,
    "critical",
    "Task Could Not Be Completed",
    "The AI scan timed out repeatedly before finishing remaining files. Already-scanned documents are saved; you can retry remaining files from the File Index."
  );
  await addAuditEvent(
    matterId,
    "ai_pipeline",
    "AI_ANALYSIS_STALLED",
    "Automatic stall recovery stopped after repeated timeouts without progress."
  );
}

const VERCEL_SOFT_SLICE_BUDGET_MS = 240_000;
const VERCEL_STALL_RECOVERY_BUDGET_MS = 180_000;
const HEARTBEAT_INTERVAL_MS = 15_000;

/**
 * Queue AI scan + analysis to run in the background. Runs for the same matter
 * never overlap. The returned promise settles when this run finishes and
 * never rejects; hand it to Next's `after()` so the server waits for it on
 * graceful shutdown.
 */
export function startBackgroundAnalysis(
  matterId: string,
  options: {
    startedAt?: number;
    forceRescanWorkingCopies?: boolean;
    onlyDocumentIds?: string[];
    scanOnly?: boolean;
    analyzeOnly?: boolean;
    isContinuation?: boolean;
    isStallRecovery?: boolean;
    softBudgetMs?: number;
  } = {}
): Promise<void> {
  const startedAt = options.startedAt ?? Date.now();
  const budgetMs =
    options.softBudgetMs ??
    (process.env.VERCEL === "1"
      ? options.isStallRecovery
        ? VERCEL_STALL_RECOVERY_BUDGET_MS
        : VERCEL_SOFT_SLICE_BUDGET_MS
      : undefined);
  let firstSync = true;

  return enqueueMatterAnalysis(
    matterId,
    async (setPhase): Promise<AnalysisRunOutcome | void> => {
      const heartbeat = setInterval(() => {
        void touchMatterAnalysisJob(matterId);
      }, HEARTBEAT_INTERVAL_MS);
      try {
        const result = await runMatterAnalysisSlice({
          matterId,
          startedAt,
          forceRescanWorkingCopies: options.forceRescanWorkingCopies ?? false,
          onProgress: setPhase,
          onlyDocumentIds: options.onlyDocumentIds,
          scanOnly: options.scanOnly ?? false,
          analyzeOnly: options.analyzeOnly ?? false,
          isContinuation: options.isContinuation ?? false,
          softDeadlineMs:
            budgetMs !== undefined ? Date.now() + budgetMs : undefined,
        });
        if (result.needsContinuation) {
          return {
            needsContinuation: true,
            continuationPhase: result.continuationPhase,
          };
        }
      } catch (err) {
        console.error(`[run-pipeline] Background analysis for matter ${matterId} failed:`, err);
        if (!(await getMatter(matterId))) return; // matter deleted mid-run
        await flagPipelineAlert(
          matterId,
          "critical",
          "Task Could Not Be Completed",
          "Something went wrong while completing this task. Your uploaded files are safely stored."
        );
        await addAuditEvent(
          matterId,
          "ai_pipeline",
          "AI_ANALYSIS_INTERRUPTED",
          "Analysis task stopped before completing."
        );
      } finally {
        clearInterval(heartbeat);
      }
    },
    async (status) => {
      if (status) {
        const resetRetries = firstSync && !options.isContinuation;
        firstSync = false;
        await upsertMatterAnalysisJob(matterId, status, { resetRetries });
      } else {
        await clearMatterAnalysisJob(matterId);
      }
    }
  );
}

export async function reanalyzeMatter(
  matterId: string,
  startedAt: number = Date.now(),
  forceRescanWorkingCopies: boolean = false,
  onProgress: SetAnalysisPhase = () => {},
  onlyDocumentIds?: string[]
): Promise<MatterWorkspace | null> {
  const result = await runMatterAnalysisSlice({
    matterId,
    startedAt,
    forceRescanWorkingCopies,
    onProgress,
    onlyDocumentIds,
    isContinuation: false,
  });
  return result.workspace;
}

export async function runMatterAnalysisSlice(params: {
  matterId: string;
  startedAt?: number;
  forceRescanWorkingCopies?: boolean;
  onProgress?: SetAnalysisPhase;
  onlyDocumentIds?: string[];
  scanOnly?: boolean;
  analyzeOnly?: boolean;
  isContinuation?: boolean;
  softDeadlineMs?: number;
}): Promise<{
  workspace: MatterWorkspace | null;
  needsContinuation?: boolean;
  continuationPhase?: string;
}> {
  const {
    matterId,
    startedAt = Date.now(),
    forceRescanWorkingCopies = false,
    onProgress = () => {},
    onlyDocumentIds,
    scanOnly = false,
    analyzeOnly = false,
    isContinuation = false,
    softDeadlineMs,
  } = params;

  const matter = await getMatter(matterId);
  if (!matter) return { workspace: null };

  const provider = resolveEffectiveProvider();

  if (provider === "deterministic") {
    const documents = await listDocumentsByMatter(matterId);
    await flagPipelineAlert(
      matterId,
      "warning",
      "AI Analysis Pending",
      "Your files are safely stored. AI analysis isn't available right now; click Re-Run AI later to scan and analyze these documents."
    );

    const current = (await getMatter(matterId)) ?? matter;
    await updateMatterFields(matterId, {
      stage: stageAfterAnalysis(matter.stage, current.stage, "uploaded_processing"),
      extractionProvider: "unconfigured",
    });

    console.warn(
      `[run-pipeline] No AI provider key configured; matter ${matterId} left pending.`
    );
    await addAuditEvent(
      matterId,
      "system",
      "AI_ANALYSIS_PENDING",
      `Archived ${documents.length} file(s); AI scan and analysis pending.`
    );

    // No AI here, so this uses the built-in rules on the client's account.
    await assessClientRole(
      matterId,
      documents,
      await listPagesByMatter(matterId),
      onProgress
    );
    await syncDerivedDeadlines(
      (await getMatter(matterId)) ?? current,
      await listFactsByMatter(matterId)
    );

    return { workspace: await getMatterWorkspace(matterId) };
  }

  // Step 1: AI scans and parses working copy documents in a bounded parallel pool
  const onlySet =
    onlyDocumentIds && onlyDocumentIds.length > 0 ? new Set(onlyDocumentIds) : null;
  const docsToScan = analyzeOnly
    ? []
    : (await listDocumentsByMatter(matterId)).filter((doc) => {
        if (doc.ingestionStatus === "duplicate") return false;
        if (doc.ingestionStatus === "corrupt_unreadable" && doc.sizeBytes === 0) return false;
        if (onlySet && !onlySet.has(doc.id)) return false;
        if (isContinuation) {
          return doc.ingestionStatus === "pending_ai_scan";
        }
        return (
          Boolean(onlySet) ||
          forceRescanWorkingCopies ||
          doc.ingestionStatus === "pending_ai_scan" ||
          doc.ingestionStatus === "ai_scan_failed"
        );
      });

  if (docsToScan.length > 0) {
    const workerCount = Math.max(
      1,
      Math.min(docsToScan.length, getAiRequestSettings().maxConcurrent)
    );
    let nextIdx = 0;
    let completed = 0;
    let pausedForBudget = false;
    let partialContinuation = false;
    onProgress(`Scanning ${docsToScan.length} document(s) (0/${docsToScan.length} done)`);

    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (nextIdx < docsToScan.length) {
          if (softDeadlineMs !== undefined && completed > 0 && Date.now() >= softDeadlineMs) {
            pausedForBudget = true;
            break;
          }
          const doc = docsToScan[nextIdx++];
          const scanResult = await scanWorkingCopyWithAi(doc, provider, {
            forceRescan: forceRescanWorkingCopies,
            softDeadlineMs,
            onChunkProgress: (savedPages, totalPages) => {
              onProgress(
                `Scanning ${doc.filename} (${savedPages}/${totalPages} page(s) saved)`
              );
            },
          });
          if (scanResult.needsContinuation) {
            pausedForBudget = true;
            partialContinuation = true;
          } else {
            completed++;
            onProgress(
              `Scanning documents (${completed}/${docsToScan.length} done): ${doc.filename}`
            );
          }
        }
      })
    );

    if (partialContinuation || (pausedForBudget && nextIdx < docsToScan.length)) {
      const remaining = Math.max(0, docsToScan.length - completed);
      const continuationPhase = `Scanned ${completed} of ${docsToScan.length} document(s); continuing remaining ${remaining} file(s)...`;
      onProgress(continuationPhase);
      return {
        workspace: await getMatterWorkspace(matterId),
        needsContinuation: true,
        continuationPhase,
      };
    }

    if (scanOnly) {
      await addAuditEvent(
        matterId,
        "ai_pipeline",
        "AI_DOCUMENT_SCAN_COMPLETE",
        `Scanned ${completed} document(s) without re-running case analysis.`
      );
      return { workspace: await getMatterWorkspace(matterId) };
    }

    if (softDeadlineMs !== undefined && Date.now() >= softDeadlineMs) {
      const continuationPhase = "Document scan complete; starting case analysis...";
      onProgress(continuationPhase);
      return {
        workspace: await getMatterWorkspace(matterId),
        needsContinuation: true,
        continuationPhase,
      };
    }
  } else if (scanOnly) {
    return { workspace: await getMatterWorkspace(matterId) };
  }

  // Step 2: AI performs full legal analysis across all AI-parsed documents and pages
  const documents = await listDocumentsByMatter(matterId);
  const pagesByDocument = await listPagesByMatter(matterId);
  const readableDocs = documents.filter(
    (d) =>
      d.ingestionStatus === "parsed_ok" ||
      d.ingestionStatus === "ocr_completed" ||
      (pagesByDocument[d.id] || []).some((p) => p.textContent.trim().length > 0)
  );

  if (readableDocs.length === 0 && documents.length > 0) {
    const details = documents
      .map((d) => `${d.filename}: ${d.statusNote || documentStatusLabel(d.ingestionStatus)}`)
      .join(" | ");
    console.error(
      `[run-pipeline] No readable documents after scan for matter ${matterId}: ${details}`
    );
    await flagPipelineAlert(
      matterId,
      "critical",
      "Task Could Not Be Completed",
      "Unable to finish processing these documents right now. Your uploaded files are safely stored."
    );
    await updateMatterFields(matterId, { extractionProvider: provider });
    await addAuditEvent(
      matterId,
      "ai_pipeline",
      "AI_SCAN_FAILED",
      "Document scan task did not complete."
    );
    return { workspace: await getMatterWorkspace(matterId) };
  }

  onProgress(
    `Analyzing the case across ${readableDocs.length} readable document(s)`
  );
  let analysis;
  try {
    analysis = polishDeep(
      await analyzeMatterWithAi(matter, documents, pagesByDocument, provider)
    );
  } catch (err) {
    console.error(`[run-pipeline] AI analysis for matter ${matterId} failed:`, err);
    await flagPipelineAlert(
      matterId,
      "critical",
      "Task Could Not Be Completed",
      "Something went wrong while completing this analysis. Your uploaded files are safely stored."
    );
    await updateMatterFields(matterId, { extractionProvider: provider });
    await addAuditEvent(
      matterId,
      "ai_pipeline",
      "AI_ANALYSIS_FAILED",
      "Analysis task did not complete."
    );
    return { workspace: await getMatterWorkspace(matterId) };
  }

  // Re-read now: the attorney or client may have acted while the AI ran.
  const current = await getMatter(matterId);
  if (!current) return { workspace: null }; // matter deleted mid-run

  const [previousFacts, previousQuestions, previousContradictions] =
    await Promise.all([
      listFactsByMatter(matterId),
      listQuestionsByMatter(matterId),
      listContradictionsByMatter(matterId),
    ]);

  const merged = carryOverHumanReview({
    previousFacts,
    previousQuestions,
    previousContradictions,
    facts: analysis.facts,
    contradictions: analysis.contradictions,
    questions: analysis.questions,
  });

  await replaceMatterAnalysis(
    matterId,
    merged.facts,
    analysis.elements,
    merged.contradictions,
    merged.questions
  );

  const completedStepTitles = new Set(
    (current.clientNextSteps || [])
      .filter((s) => s.completed)
      .map((s) => s.title.toLowerCase().trim())
  );
  const mergedClientSteps = analysis.clientNextSteps
    ? analysis.clientNextSteps.map((s) => ({
        ...s,
        completed: completedStepTitles.has(s.title.toLowerCase().trim()),
      }))
    : current.clientNextSteps;

  let opposingPatch: ReturnType<typeof buildMatterUpdateForOpposingParty> | undefined;
  if (
    current.opposingPartyAssessment?.source !== "user" &&
    (isPendingOpposingParty(current.opposingParty) || !current.opposingPartyAssessment)
  ) {
    let detectedOpposing =
      analysis.rawOpposingParty && analysis.providerUsed !== "deterministic"
        ? parseOpposingPartyResponse(
            analysis.rawOpposingParty,
            current,
            documents,
            pagesByDocument,
            analysis.providerUsed as LiveAiProvider
          )
        : null;

    if (!detectedOpposing && isPendingOpposingParty(current.opposingParty)) {
      onProgress("Identifying the opposing party from the scanned records");
      detectedOpposing = await detectOpposingParty(current, documents, pagesByDocument);
    }

    if (detectedOpposing) {
      opposingPatch = buildMatterUpdateForOpposingParty(current, detectedOpposing);
    }
  }

  const updatedMatter = await updateMatterFields(matterId, {
    ...(opposingPatch ?? {}),
    stage: stageAfterAnalysis(matter.stage, current.stage, "attorney_review"),
    extractionProvider: analysis.providerUsed,
    governingLaw: analysis.governingLaw ?? current.governingLaw,
    venueOrArbitration: analysis.venueOrArbitration ?? current.venueOrArbitration,
    curePeriodDays: analysis.curePeriodDays ?? current.curePeriodDays,
    liabilityCapCents: analysis.liabilityCapCents ?? current.liabilityCapCents,
    legalPlan: analysis.legalPlan ?? current.legalPlan,
    clientNextSteps: mergedClientSteps,
  });

  if (opposingPatch) {
    await addAuditEvent(
      matterId,
      "ai_pipeline",
      "OPPOSING_PARTY_DETECTED",
      `AI identified opposing party "${opposingPatch.opposingParty}" (${opposingPatch.opposingPartyAssessment.confidence} confidence).`
    );
  }

  await syncDerivedDeadlines(updatedMatter ?? current, merged.facts);

  const elapsed = Date.now() - startedAt;
  await addStageTiming(
    matterId,
    "ai_pipeline",
    elapsed,
    "system",
    `${documents.length} file(s); ${analysis.facts.length} fact(s).`
  );

  await addAuditEvent(
    matterId,
    "ai_pipeline",
    "AI_SCAN_AND_ANALYSIS_COMPLETE",
    `AI scanned ${documents.length} document(s) and extracted ${analysis.facts.length} fact(s), ${analysis.elements.length} element assessment(s), ${analysis.contradictions.length} risk flag(s), and ${analysis.questions.length} follow-up item(s).`
  );

  await assessClientRole(matterId, documents, pagesByDocument, onProgress);

  // Guarantee AI-recommended clientNextSteps when a live AI provider is active.
  if (
    (!mergedClientSteps || mergedClientSteps.length === 0) &&
    analysis.providerUsed !== "deterministic"
  ) {
    const latestWs = await getMatterWorkspace(matterId);
    if (latestWs) {
      try {
        onProgress("Generating AI-recommended next legal steps");
        const aiSteps = polishDeep(
          await generateAiClientNextSteps(
            latestWs,
            analysis.providerUsed as LiveAiProvider
          )
        );
        await updateMatterFields(matterId, {
          clientNextSteps: aiSteps.map((s) => ({
            ...s,
            completed: completedStepTitles.has(s.title.toLowerCase().trim()),
          })),
        });
      } catch (err) {
        console.error(`[run-pipeline] Fallback AI next-steps generation failed for ${matterId}:`, err);
      }
    }
  }

  return { workspace: await getMatterWorkspace(matterId) };
}
