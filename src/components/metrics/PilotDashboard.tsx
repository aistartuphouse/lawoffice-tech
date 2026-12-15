"use client";

import React from "react";
import { Activity, CheckCircle2, Clock, FileCheck2, ShieldAlert } from "lucide-react";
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
    <div className="space-y-6">
      <div className="rounded-xl border border-sky-400/20 bg-[#061329] p-6">
        <p className="font-mono-code text-xs uppercase tracking-[0.2em] text-[#00A8FF]">
          Pilot Measurement Discipline · Stage-by-Stage QA
        </p>
        <h2 className="mt-1 text-2xl font-bold text-white">
          Effort, Quote Grounding & Failure-Mode Telemetry
        </h2>
        <p className="mt-1 text-sm text-[#93A6C7]">
          Tracks human minutes spent reviewing, AI quote-span verification pass rates, and caught errors/contradictions—never speed alone.
        </p>

        <div className="mt-5 grid gap-4 sm:grid-cols-4">
          <div className="rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-4">
            <div className="flex items-center justify-between text-xs text-[#93A6C7]">
              <span>Pilot Matters</span>
              <Activity className="h-4 w-4 text-[#00A8FF]" />
            </div>
            <p className="mt-2 font-display text-4xl font-bold text-white">
              {totalMatters}
            </p>
          </div>
          <div className="rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-4">
            <div className="flex items-center justify-between text-xs text-[#93A6C7]">
              <span>Quote-Grounding Rate</span>
              <FileCheck2 className="h-4 w-4 text-emerald-400" />
            </div>
            <p className="mt-2 font-display text-4xl font-bold text-emerald-400">
              {avgProvenance}%
            </p>
          </div>
          <div className="rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-4">
            <div className="flex items-center justify-between text-xs text-[#93A6C7]">
              <span>Attorney Review Minutes</span>
              <Clock className="h-4 w-4 text-[#C9A45C]" />
            </div>
            <p className="mt-2 font-display text-4xl font-bold text-[#C9A45C]">
              {totalAttorneyMin}m
            </p>
            <p className="mt-0.5 font-mono-code text-[11px] text-[#93A6C7]">
              Avg AI prep: {avgPipelineSec}s/case
            </p>
          </div>
          <div className="rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-4">
            <div className="flex items-center justify-between text-xs text-[#93A6C7]">
              <span>Flagged / Rejected AI Items</span>
              <ShieldAlert className="h-4 w-4 text-amber-400" />
            </div>
            <p className="mt-2 font-display text-4xl font-bold text-amber-300">
              {totalRejectedOrFlagged}
            </p>
          </div>
        </div>
      </div>

      {/* Stage-by-Stage Table */}
      <div className="overflow-hidden rounded-xl border border-sky-400/20 bg-[#061329]">
        <div className="border-b border-sky-400/15 px-5 py-3">
          <h3 className="text-sm font-semibold text-white">
            Per-Matter Quality & Timing Breakdown
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-sky-400/15 bg-[#081C38] font-mono-code text-[10px] uppercase text-[#93A6C7]">
              <tr>
                <th className="px-4 py-3">Matter</th>
                <th className="px-4 py-3">Stage</th>
                <th className="px-4 py-3">Engine</th>
                <th className="px-4 py-3">Coverage</th>
                <th className="px-4 py-3">Grounding</th>
                <th className="px-4 py-3">Open Alerts</th>
                <th className="px-4 py-3">Attorney Approvals</th>
                <th className="px-4 py-3">Review Time</th>
              </tr>
            </thead>
            <tbody>
              {queue.map((item) => (
                <tr
                  key={item.matter.id}
                  onClick={() => onSelectMatter(item.matter.id)}
                  className="cursor-pointer border-b border-sky-400/10 text-slate-200 transition hover:bg-[#081C38]/70"
                >
                  <td className="px-4 py-3 font-medium text-white">
                    {item.matter.title}
                  </td>
                  <td className="px-4 py-3 font-mono-code uppercase text-[#00A8FF]">
                    {item.matter.stage.replace(/_/g, " ")}
                  </td>
                  <td className="px-4 py-3 font-mono-code">
                    {item.matter.extractionProvider}
                  </td>
                  <td className="px-4 py-3">
                    {item.metrics.coverage.parsedOk +
                      item.metrics.coverage.ocrCompleted}
                    /{item.metrics.coverage.totalFiles} readable
                  </td>
                  <td className="px-4 py-3 text-emerald-300">
                    {item.metrics.provenancePassRate}%
                  </td>
                  <td className="px-4 py-3">
                    {item.metrics.unresolvedContradictions}
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                      {item.metrics.attorneyApprovedFacts}/{item.metrics.totalFacts}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono-code">
                    {(item.totalAttorneyReviewMs / 1000).toFixed(1)}s
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
