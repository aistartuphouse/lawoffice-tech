"use client";

import React from "react";
import type { MatterQueueItem } from "@/lib/domain/types";

interface PilotDashboardProps {
  queue: MatterQueueItem[];
  onSelectMatter: (matterId: string) => void;
}

export function PilotDashboard({ queue, onSelectMatter }: PilotDashboardProps) {
  const totalMatters = queue.length;
  const avgProvenance =
    totalMatters === 0
      ? 100
      : Math.round(
          queue.reduce((acc, q) => acc + q.metrics.provenancePassRate, 0) /
            totalMatters
        );

  const totalAttorneyMin = (
    queue.reduce((acc, q) => acc + q.totalAttorneyReviewMs, 0) / 60000
  ).toFixed(2);

  const avgPipelineSec =
    totalMatters === 0
      ? "0.0"
      : (
          queue.reduce((acc, q) => acc + q.totalPipelineMs, 0) /
          totalMatters /
          1000
        ).toFixed(2);

  const totalRejectedOrFlagged = queue.reduce(
    (acc, q) =>
      acc +
      q.metrics.attorneyRejectedFacts +
      q.metrics.unverifiedInferenceFacts,
    0
  );

  return (
    <div className="space-y-5">
      <div className="lot-view-head">
        <div>
          <h2 className="lot-view-title">Pilot telemetry.</h2>
          <p className="lot-view-sub">
            Human review time, quote-grounding verification rates, and caught AI issues — never speed alone.
          </p>
        </div>
        <span className="lot-mono text-[10.5px] uppercase tracking-[0.12em] text-[#5F7398]">
          Avg AI prep: {avgPipelineSec}s / case
        </span>
      </div>

      <div className="lot-stat-row">
        <div className="lot-stat">
          <div className="v">{totalMatters}</div>
          <div className="l">Pilot matters</div>
        </div>
        <div className="lot-stat ok">
          <div className="v">{avgProvenance}%</div>
          <div className="l">Quote-grounding rate</div>
        </div>
        <div className="lot-stat gold">
          <div className="v">{totalAttorneyMin}m</div>
          <div className="l">Attorney review minutes</div>
        </div>
        <div className={`lot-stat${totalRejectedOrFlagged > 0 ? " alert" : " ok"}`}>
          <div className="v">{totalRejectedOrFlagged}</div>
          <div className="l">Flagged / rejected AI items</div>
        </div>
      </div>

      <div className="lot-panel overflow-hidden">
        <div className="lot-panel-head">
          <span className="lot-panel-title">Per-Matter Quality &amp; Timing Breakdown</span>
          <span className="lot-mono text-[10.5px] text-[#5F7398]">
            {queue.length} tracked
          </span>
        </div>
        <div className="lot-tbl-wrap">
          <table className="lot-tbl">
            <thead>
              <tr>
                <th>Matter</th>
                <th>Stage</th>
                <th>Engine</th>
                <th>Coverage</th>
                <th>Grounding</th>
                <th>Open Alerts</th>
                <th>Approvals</th>
                <th>Review Time</th>
              </tr>
            </thead>
            <tbody>
              {queue.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-[#5F7398]">
                    No matters recorded yet.
                  </td>
                </tr>
              ) : (
                queue.map((item) => (
                  <tr
                    key={item.matter.id}
                    onClick={() => onSelectMatter(item.matter.id)}
                    className="cursor-pointer"
                  >
                    <td>
                      <b>{item.matter.title}</b>
                    </td>
                    <td>
                      <span className="lot-chip ai">
                        {item.matter.stage.replace(/_/g, " ")}
                      </span>
                    </td>
                    <td className="lot-mono text-[11.5px]">
                      {item.matter.extractionProvider}
                    </td>
                    <td className="lot-mono text-[11.5px]">
                      {item.metrics.coverage.parsedOk +
                        item.metrics.coverage.ocrCompleted}
                      /{item.metrics.coverage.totalFiles}
                    </td>
                    <td>
                      <span className="lot-chip ok">
                        {item.metrics.provenancePassRate}%
                      </span>
                    </td>
                    <td className="lot-mono text-[11.5px]">
                      {item.metrics.unresolvedContradictions}
                    </td>
                    <td className="lot-mono text-[11.5px]">
                      {item.metrics.attorneyApprovedFacts}/{item.metrics.totalFacts}
                    </td>
                    <td className="lot-mono text-[11.5px]">
                      {(item.totalAttorneyReviewMs / 1000).toFixed(1)}s
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
