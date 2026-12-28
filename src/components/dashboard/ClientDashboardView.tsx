"use client";

import React from "react";
import { Plus } from "lucide-react";
import { EmptyArt, GoldRule } from "@/components/ui/Brand";
import type { AttorneyRoute } from "@/lib/attorney/practice";
import { pinnedFirst } from "@/lib/client/dashboard-summary";
import type { MatterQueueItem, UserAccount, UserPreferences } from "@/lib/domain/types";
import { CaseCard } from "./CaseCard";

interface ClientDashboardViewProps {
  user: UserAccount;
  queue: MatterQueueItem[];
  loading: boolean;
  /** True when the case list could not be loaded, so "no cases" would be wrong. */
  loadFailed?: boolean;
  onNavigate: (route: AttorneyRoute) => void;
  onDeleteCase: (matterId: string) => Promise<void>;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => Promise<boolean>;
}

export function ClientDashboardView({
  user,
  queue,
  loading,
  loadFailed = false,
  onNavigate,
  onDeleteCase,
  onUpdatePreferences,
}: ClientDashboardViewProps) {
  const firstName = user.fullName.trim().split(/\s+/)[0];
  const firstLoad = loading && queue.length === 0;
  const empty = !firstLoad && queue.length === 0 && !loadFailed;
  const pinned = user.preferences?.pinnedCases ?? [];
  const colors = user.preferences?.caseColors ?? {};

  return (
    <div className="cp-dashboard">
      <header className="cp-dashboard-head">
        <div>
          <h1 className="lot-view-title cp-page-title">
            {queue.length > 0 ? "Welcome back" : "Welcome"}, {firstName}
          </h1>
          <GoldRule />
        </div>
      </header>

      {empty ? (
        <section aria-labelledby="my-cases">
          <h2 id="my-cases" className="cp-section-title">
            My Cases
          </h2>
          <div className="lot-empty-card cp-empty">
            <EmptyArt name="case" />
            <h3 className="big">Your first case starts here.</h3>
            <p>
              Upload your contracts, emails, invoices or notices. We&rsquo;ll organize them into a
              clear timeline and show you what to do next.
            </p>
            <button
              type="button"
              onClick={() => onNavigate({ view: "new" })}
              className="lot-btn lot-btn-primary cp-btn-lg"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Start a Case
            </button>
          </div>
        </section>
      ) : (
        <section aria-labelledby="my-cases">
          <h2 id="my-cases" className="cp-section-title">
            My Cases
            {queue.length > 1 && <span>{queue.length}</span>}
          </h2>
          {firstLoad ? (
            <div role="status" className="cp-case-grid">
              <span className="sr-only">Loading your cases…</span>
              {[0, 1].map((i) => (
                <div key={i} className="cp-case-card cp-skeleton" aria-hidden="true">
                  <span className="cp-case-icon" />
                  <b />
                  <b className="short" />
                </div>
              ))}
            </div>
          ) : (
            <ul className="cp-case-grid">
              {pinnedFirst(queue, pinned).map((item) => {
                const { id } = item.matter;
                return (
                  <CaseCard
                    key={id}
                    item={item}
                    canDelete={item.matter.ownerUserId === user.id}
                    pinned={pinned.includes(id)}
                    color={colors[id] ?? "blue"}
                    onOpen={onNavigate}
                    onPin={(on) =>
                      void onUpdatePreferences({
                        pinnedCases: on ? [id, ...pinned] : pinned.filter((p) => p !== id),
                      })
                    }
                    onColor={(color) =>
                      void onUpdatePreferences({ caseColors: { ...colors, [id]: color } })
                    }
                    onDelete={() => onDeleteCase(id)}
                  />
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
