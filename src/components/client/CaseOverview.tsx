"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
} from "lucide-react";
import type { MatterWorkspace, SourceQuoteAnchor } from "@/lib/domain/types";
import {
  caseSummaryText,
  clientVisibleFacts,
  datedFacts,
  formatUsd,
  getCaseStrength,
  getClientTasks,
  getLeverage,
  getRequiredAction,
  getVulnerabilities,
  knownValue,
  type CaseStrength,
  type ClientTask,
} from "@/lib/client/case-overview";
import { ClientRolePanel } from "@/components/workspace/ClientRolePanel";
import { OpposingPartyPanel } from "@/components/workspace/OpposingPartyPanel";
import { CaseTimeline } from "./CaseTimeline";
import { DocumentPreviewPanel } from "./DocumentPreviewPanel";
import { TasksSection } from "./TasksSection";

interface CaseOverviewProps {
  workspace: MatterWorkspace;
  currentUserId: string;
  timelineOrder: "asc" | "desc";
  selectedDocId: string | null;
  selectedPage: number;
  activeAnchor: SourceQuoteAnchor | null;
  /** Changes whenever a citation is opened, so the viewer is brought into view. */
  inspectCount: number;
  uploading: boolean;
  onInspectAnchor: (anchor: SourceQuoteAnchor) => void;
  onSelectDocument: (docId: string) => void;
  onPageChange: (page: number) => void;
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
  onUpload: () => void;
  onTaskAction: (task: ClientTask) => void;
  onOpenDocuments: () => void;
  onOpenEvidence: () => void;
  onOpenTasks: () => void;
  onOpenTimeline: () => void;
}

const VISIBLE_ITEMS = 3;
const RING_RADIUS = 42;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

function StrengthRing({ strength }: { strength: CaseStrength }) {
  const { supported, partial, missing, total } = strength;
  const arc = (count: number) => (count / total) * RING_LENGTH;
  return (
    <div
      role="img"
      aria-label={`${supported} of ${total} key points supported by records, ${partial} partly supported, ${missing} not yet supported`}
      className="cp-ring"
    >
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r={RING_RADIUS} className="track" />
        <circle
          cx="50"
          cy="50"
          r={RING_RADIUS}
          className="partial"
          strokeDasharray={`${arc(supported + partial)} ${RING_LENGTH}`}
        />
        <circle
          cx="50"
          cy="50"
          r={RING_RADIUS}
          className="supported"
          strokeDasharray={`${arc(supported)} ${RING_LENGTH}`}
        />
      </svg>
      <span aria-hidden="true">
        <b>
          {supported}/{total}
        </b>
        points backed
      </span>
    </div>
  );
}

export function CaseOverview({
  workspace,
  currentUserId,
  timelineOrder,
  selectedDocId,
  selectedPage,
  activeAnchor,
  inspectCount,
  uploading,
  onInspectAnchor,
  onSelectDocument,
  onPageChange,
  onWorkspaceUpdated,
  onUpload,
  onTaskAction,
  onOpenDocuments,
  onOpenEvidence,
  onOpenTasks,
  onOpenTimeline,
}: CaseOverviewProps) {
  const { matter, documents, pagesByDocument, facts } = workspace;
  const analysisRunning = Boolean(workspace.analysisJob?.running);
  const viewerRef = useRef<HTMLDivElement>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [allGaps, setAllGaps] = useState(false);

  const strength = useMemo(() => getCaseStrength(workspace), [workspace]);
  const leverage = useMemo(() => getLeverage(workspace), [workspace]);
  const gaps = useMemo(() => getVulnerabilities(workspace), [workspace]);
  const tasks = useMemo(
    () => getClientTasks(workspace, currentUserId),
    [workspace, currentUserId]
  );
  const required = useMemo(() => getRequiredAction(tasks), [tasks]);
  const events = useMemo(
    () => datedFacts(clientVisibleFacts(facts), timelineOrder),
    [facts, timelineOrder]
  );

  // Opening a citation brings the viewer into view when it is off screen
  // (always the case on phones, where the columns are stacked).
  const seenInspect = useRef(inspectCount);
  useEffect(() => {
    if (seenInspect.current === inspectCount) return;
    seenInspect.current = inspectCount;
    const el = viewerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.top < 0 || rect.top > window.innerHeight * 0.4) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    el.querySelector<HTMLElement>(".cp-viewer")?.focus({ preventScroll: true });
  }, [inspectCount]);

  const details: Array<[string, string | null | undefined]> = [
    ["Other party", knownValue(matter.opposingParty)],
    ["Type of case", matter.disputeType],
    ["Location", knownValue(matter.jurisdiction)],
    ["Amount claimed", formatUsd(matter.claimedAmountCents)],
    ["Governing law", matter.governingLaw],
    [
      "Time to fix a breach",
      matter.curePeriodDays !== undefined
        ? `${matter.curePeriodDays} days after written notice`
        : null,
    ],
  ];

  return (
    <>
      {required && (
        <div
          role="region"
          aria-label="Action required"
          className={`cp-banner ${required.tone}`}
        >
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          <p>{required.message}</p>
          <div>
            {required.moreCount > 0 && (
              <button type="button" onClick={onOpenTasks} className="cp-banner-more">
                +{required.moreCount} more
              </button>
            )}
            <button
              type="button"
              onClick={() => onTaskAction(required.task)}
              className="cp-banner-action"
            >
              {required.task.action === "answer"
                ? "Answer now"
                : required.task.action === "upload"
                ? "Upload records"
                : required.task.action === "calendar"
                ? "View date"
                : "See checklist"}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <nav aria-label="Jump to" className="cp-jump">
        <a href="#cp-tasks-title">Tasks</a>
        <a href="#cp-viewer">Documents</a>
        <a href="#cp-timeline-title">Timeline</a>
      </nav>

      <div className="cp-overview">
        <div className="cp-intel">
          <section className="cp-section cp-summary" aria-labelledby="cp-summary-title">
            <div className="cp-summary-text">
              <h2 id="cp-summary-title" className="cp-label">
                Case summary
              </h2>
              <p className={summaryOpen ? "ja-wrap" : "ja-wrap cp-clamp"}>
                {caseSummaryText(matter)}
              </p>
              <button
                type="button"
                aria-expanded={summaryOpen}
                aria-controls="cp-summary-more"
                onClick={() => setSummaryOpen((v) => !v)}
                className="cp-link"
              >
                {summaryOpen ? "Hide full summary" : "View full summary"}
                <ChevronDown
                  className={`cp-chevron${summaryOpen ? " open" : ""}`}
                  aria-hidden="true"
                />
              </button>
            </div>

            <div className="cp-strength">
              <h2 className="cp-label">Case strength</h2>
              {strength ? (
                <StrengthRing strength={strength} />
              ) : (
                <p className="cp-strength-empty">
                  {analysisRunning
                    ? "We'll show this once your documents have been read."
                    : "Not assessed yet. This appears after your documents are analyzed."}
                </p>
              )}
            </div>

            <div
              id="cp-summary-more"
              className={`lot-accordion cp-summary-more${summaryOpen ? " open" : ""}`}
            >
              <div className="lot-accordion-inner">
                <dl className="cp-details">
                  {details.map(
                    ([label, value]) =>
                      value && (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{value}</dd>
                        </div>
                      )
                  )}
                </dl>
                <div className="space-y-2.5">
                  <ClientRolePanel
                    matterId={matter.id}
                    assessment={matter.clientRole}
                    readOnly
                    onWorkspaceUpdated={onWorkspaceUpdated}
                    onInspectAnchor={onInspectAnchor}
                  />
                  <OpposingPartyPanel
                    matterId={matter.id}
                    opposingParty={matter.opposingParty}
                    opposingAliases={matter.opposingAliases}
                    assessment={matter.opposingPartyAssessment}
                    readOnly
                    onWorkspaceUpdated={onWorkspaceUpdated}
                    onInspectAnchor={onInspectAnchor}
                  />
                </div>
              </div>
            </div>
          </section>

          <section className="cp-section" aria-labelledby="cp-leverage-title">
            <h2 id="cp-leverage-title" className="cp-label good">
              Winning leverage
            </h2>
            {leverage.length === 0 ? (
              <p className="cp-quiet">
                {analysisRunning
                  ? "We're looking for supporting evidence in your documents."
                  : "No confirmed supporting evidence yet. Contracts, signed records and payment history help most."}
              </p>
            ) : (
              <ul className="cp-points">
                {leverage.slice(0, VISIBLE_ITEMS).map((item) => (
                  <li key={item.key}>
                    <CheckCircle2 className="good" aria-hidden="true" />
                    <div>
                      <h3>{item.title}</h3>
                      <p>{item.detail}</p>
                    </div>
                    {item.anchor && (
                      <button
                        type="button"
                        onClick={() => onInspectAnchor(item.anchor!)}
                        aria-label={`View evidence: ${item.title}`}
                        className="cp-link"
                      >
                        View evidence
                        <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {leverage.length > VISIBLE_ITEMS && (
              <button type="button" onClick={onOpenEvidence} className="cp-link">
                See all evidence
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </section>

          <section className="cp-section" aria-labelledby="cp-gaps-title">
            <h2 id="cp-gaps-title" className="cp-label warn">
              Potential vulnerabilities
            </h2>
            {gaps.length === 0 ? (
              <p className="cp-quiet">
                {analysisRunning
                  ? "We're checking your documents for gaps."
                  : strength
                  ? "No gaps or inconsistencies are flagged right now."
                  : "Gaps and inconsistencies will be listed here once your documents are analyzed."}
              </p>
            ) : (
              <ul className="cp-points">
                {(allGaps ? gaps : gaps.slice(0, VISIBLE_ITEMS)).map((item) => (
                  <li key={item.key}>
                    <AlertCircle
                      className={item.severity === "critical" ? "bad" : "warn"}
                      aria-hidden="true"
                    />
                    <div>
                      <h3>{item.title}</h3>
                      <p>{item.detail}</p>
                    </div>
                    {item.uploadLabel ? (
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={onUpload}
                        aria-label={`${item.uploadLabel}: ${item.title}`}
                        className="cp-link"
                      >
                        {item.uploadLabel}
                        <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                    ) : (
                      item.anchor && (
                        <button
                          type="button"
                          onClick={() => onInspectAnchor(item.anchor!)}
                          aria-label={`View passage: ${item.title}`}
                          className="cp-link"
                        >
                          View passage
                          <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )
                    )}
                  </li>
                ))}
              </ul>
            )}
            {gaps.length > VISIBLE_ITEMS && (
              <button
                type="button"
                aria-expanded={allGaps}
                onClick={() => setAllGaps((v) => !v)}
                className="cp-link"
              >
                {allGaps ? "Show fewer" : `Show all ${gaps.length}`}
                <ChevronDown
                  className={`cp-chevron${allGaps ? " open" : ""}`}
                  aria-hidden="true"
                />
              </button>
            )}
          </section>

          <TasksSection
            matterId={matter.id}
            tasks={tasks}
            onWorkspaceUpdated={onWorkspaceUpdated}
            onAction={onTaskAction}
            onViewAll={onOpenTasks}
          />
        </div>

        <div id="cp-viewer" ref={viewerRef} className="cp-viewer-col">
          <DocumentPreviewPanel
            matterId={matter.id}
            documents={documents}
            pagesByDocument={pagesByDocument}
            selectedDocId={selectedDocId}
            selectedPage={selectedPage}
            activeAnchor={activeAnchor}
            analysisRunning={analysisRunning}
            uploading={uploading}
            onSelectDocument={onSelectDocument}
            onPageChange={onPageChange}
            onUpload={onUpload}
            onViewAll={onOpenDocuments}
          />
        </div>
      </div>

      <CaseTimeline
        matterId={matter.id}
        events={events}
        analysisRunning={analysisRunning}
        onInspectAnchor={onInspectAnchor}
        onOpenFullTimeline={onOpenTimeline}
      />
    </>
  );
}
