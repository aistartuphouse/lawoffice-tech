"use client";

import React from "react";
import type { LucideIcon } from "lucide-react";

interface PlaceholderTabProps {
  title: string;
  badge?: string;
  description: string;
  plannedItems: string[];
  note?: string;
  icon: LucideIcon;
}

export function PlaceholderTab({
  title,
  badge = "Coming Soon",
  description,
  plannedItems,
  note = "No live data is connected to this section yet. Placeholder view preserved from the lawoffice.tech design while core workspace features are wired up.",
  icon: Icon,
}: PlaceholderTabProps) {
  return (
    <div className="space-y-4">
      <div className="lot-view-head">
        <div>
          <h1 className="lot-view-title">{title}</h1>
          <p className="lot-view-sub">{description}</p>
        </div>
        <span className="lot-chip gold">{badge}</span>
      </div>

      <div className="lot-empty-card text-left">
        <div className="flex flex-col items-center text-center">
          <Icon className="mb-3 h-6 w-6 text-[#5F7398]" />
          <div className="big">{title} is not connected yet</div>
          <p>{note}</p>
        </div>
      </div>

      <div className="lot-panel">
        <div className="lot-panel-head">
          <span className="lot-panel-title">Planned Capabilities</span>
        </div>
        <div className="lot-panel-body">
          <ul className="grid gap-2.5 text-[13px] text-[#93A6C7] sm:grid-cols-2">
            {plannedItems.map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#00A8FF]" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
