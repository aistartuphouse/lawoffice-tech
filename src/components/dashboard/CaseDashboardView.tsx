"use client";

import React, { useState } from "react";
import { Plus } from "lucide-react";
import { EmptyArt, GoldRule } from "@/components/ui/Brand";
import { NoResults } from "@/components/ui/NoResults";
import { MatterShareModal } from "@/components/workspace/MatterShareModal";
import { pageOf, searchCases, type AttorneyRoute } from "@/lib/attorney/practice";
import { pinnedFirst } from "@/lib/client/dashboard-summary";
import type { MatterQueueItem, UserAccount, UserPreferences } from "@/lib/domain/types";
import { CaseCard } from "./CaseCard";
import { ClientSearchBar } from "./ClientSearchBar";
import { RouteLink } from "./RouteLink";
import { TablePagination } from "./TablePagination";

/** What to put back when an attorney returns to the list. */
export interface CaseSearchState {
  query: string;
  page: number;
}
export const EMPTY_CASE_SEARCH: CaseSearchState = { query: "", page: 1 };

interface CaseDashboardViewProps {
  user: UserAccount;
  queue: MatterQueueItem[];
  loading: boolean;
  /** True when the case list could not be loaded, so "no cases" would be wrong. */
  loadFailed?: boolean;
  onNavigate: (route: AttorneyRoute) => void;
  onDeleteCase: (matterId: string) => Promise<void>;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => Promise<boolean>;
  /** Counsel has more cases, for more people: a search, the client on each folder, and sharing. */
  counsel?: {
    search: CaseSearchState;
    onSearch: (state: CaseSearchState) => void;
    onSharingChanged: () => void;
  };
}

/** Home for clients and counsel: every case as a folder. */
export function CaseDashboardView({
  user,
  queue,
  loading,
  loadFailed = false,
  onNavigate,
  onDeleteCase,
  onUpdatePreferences,
  counsel,
}: CaseDashboardViewProps) {
  const [sharing, setSharing] = useState<MatterQueueItem | null>(null);
  const firstName = user.fullName.trim().split(/\s+/)[0];
  const firstLoad = loading && queue.length === 0;
  const empty = !firstLoad && queue.length === 0 && !loadFailed;
  const pinned = user.preferences?.pinnedCases ?? [];
  const colors = user.preferences?.caseColors ?? {};
  const found = pinnedFirst(counsel ? searchCases(queue, counsel.search.query) : queue, pinned);
  const { page, pageCount, rows } = pageOf(found, counsel?.search.page ?? 1);

  return (
    <div className="cp-dashboard">
      <header className="cp-dashboard-head">
        <div>
          <h1 className="lot-view-title cp-page-title">
            {queue.length > 0 ? "Welcome back" : "Welcome"}, {firstName}
          </h1>
          <GoldRule />
        </div>
        {counsel && (
          <RouteLink route={{ view: "clients" }} onNavigate={onNavigate} className="at-link">
            My Clients
          </RouteLink>
        )}
      </header>

      {empty ? (
        <section aria-labelledby="my-cases">
          <h2 id="my-cases" className="cp-section-title">
            My Cases
          </h2>
          <div className="lot-empty-card cp-empty">
            <EmptyArt name="case" />
            <h3 className="big">{counsel ? "No cases yet" : "Your first case starts here."}</h3>
            <p>
              {counsel
                ? "Cases appear here once you start one or someone shares one with you."
                : "Upload your contracts, emails, invoices or notices. We’ll organize them into a clear timeline and show you what to do next."}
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
          {counsel && queue.length > 0 && (
            <ClientSearchBar
              value={counsel.search.query}
              placeholder="Search by case, client or docket number"
              onChange={(query) => counsel.onSearch({ query, page: 1 })}
            />
          )}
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
          ) : counsel && queue.length > 0 && found.length === 0 ? (
            <NoResults clearLabel="Show all cases" onClear={() => counsel.onSearch(EMPTY_CASE_SEARCH)} />
          ) : (
            <ul className="cp-case-grid">
              {(counsel ? rows : found).map((item) => {
                const { id } = item.matter;
                return (
                  <CaseCard
                    key={id}
                    item={item}
                    canDelete={item.matter.ownerUserId === user.id}
                    clientName={counsel && item.matter.clientName}
                    onShare={
                      counsel && item.matter.ownerUserId === user.id ? () => setSharing(item) : undefined
                    }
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
          {counsel && pageCount > 1 && (
            <TablePagination
              page={page}
              pageCount={pageCount}
              total={found.length}
              noun={["case", "cases"]}
              onPageChange={(next) => counsel.onSearch({ ...counsel.search, page: next })}
            />
          )}
        </section>
      )}
      {sharing && (
        <MatterShareModal
          matterId={sharing.matter.id}
          matterTitle={sharing.matter.title}
          defaultEmail={sharing.matter.clientEmail}
          onClose={() => {
            setSharing(null);
            counsel?.onSharingChanged();
          }}
        />
      )}
    </div>
  );
}
