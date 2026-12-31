"use client";

import React, { useLayoutEffect, useMemo, useRef } from "react";
import { Plus } from "lucide-react";
import { BalanceLoader, EmptyArt } from "@/components/ui/Brand";
import { NoResults } from "@/components/ui/NoResults";
import {
  buildClientDirectory,
  hasNoClient,
  pageOf,
  searchClients,
  type AttorneyRoute,
} from "@/lib/attorney/practice";
import type { MatterQueueItem } from "@/lib/domain/types";
import { ClientSearchBar } from "./ClientSearchBar";
import { RouteLink, rowClick } from "./RouteLink";
import { TablePagination } from "./TablePagination";

/** What to put back when the attorney returns to the list. */
export interface DirectoryState {
  query: string;
  page: number;
  scrollY: number;
  openedClientId?: string;
}

interface AttorneyClientDirectoryProps {
  queue: MatterQueueItem[];
  loading: boolean;
  /** True when cases could not be loaded, so "no clients" would be wrong. */
  loadFailed: boolean;
  state: DirectoryState;
  onStateChange: (state: DirectoryState) => void;
  onNavigate: (route: AttorneyRoute) => void;
}

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

export function AttorneyClientDirectory({
  queue,
  loading,
  loadFailed,
  state,
  onStateChange,
  onNavigate,
}: AttorneyClientDirectoryProps) {
  const clients = useMemo(() => buildClientDirectory(queue), [queue]);
  const unlinked = queue.filter(hasNoClient).length;
  const matching = useMemo(
    () => searchClients(clients, state.query),
    [clients, state.query]
  );
  const { page, pageCount, rows } = pageOf(matching, state.page);

  // Coming back from a client: same place in the list, same row in focus.
  const listRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!state.openedClientId) return;
    listRef.current
      ?.querySelector<HTMLElement>(
        `[data-client-id="${CSS.escape(state.openedClientId)}"]`
      )
      ?.focus({ preventScroll: true });
    window.scrollTo({ top: state.scrollY, behavior: "instant" });
    // Only when the list appears, not while it is being used.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openClient(clientId: string) {
    onStateChange({
      ...state,
      page,
      scrollY: window.scrollY,
      openedClientId: clientId,
    });
    onNavigate({ view: "client", clientId });
  }

  const startNewCase = (
    <RouteLink
      route={{ view: "new" }}
      onNavigate={onNavigate}
      className="lot-btn lot-btn-gold at-btn"
    >
      <Plus className="h-4 w-4" aria-hidden="true" />
      Start New Case
    </RouteLink>
  );

  return (
    <div className="at-directory">
      <div className="at-head">
        <h1 className="lot-view-title at-title">My Clients</h1>
        <RouteLink route={{ view: "cases" }} onNavigate={onNavigate} className="at-link">
          My Cases
        </RouteLink>
      </div>

      <div ref={listRef} className="lot-panel at-panel at-directory-panel">
        {loading && queue.length === 0 ? (
          <div className="at-state" role="status">
            <BalanceLoader />
            <p>Loading your clients…</p>
          </div>
        ) : loadFailed && queue.length === 0 ? (
          <div className="at-state">
            <h2>Clients unavailable</h2>
            <p>We couldn&apos;t load your clients. Use Try again above.</p>
          </div>
        ) : clients.length === 0 ? (
          <div className="at-state">
            <EmptyArt name="case" />
            <h2>No clients yet</h2>
            <p>
              {unlinked > 0
                ? `You have ${plural(unlinked, "case")} with no client account. Open Messages to see ${unlinked === 1 ? "it" : "them"}. Clients appear here once you share a case with their account.`
                : "Clients appear here once you share a case with their account, or they share one with you."}
            </p>
            {startNewCase}
          </div>
        ) : (
          <>
            <ClientSearchBar
              value={state.query}
              placeholder="Search by name or email"
              onChange={(query) => onStateChange({ ...state, query, page: 1 })}
            />
            {matching.length === 0 ? (
              <NoResults onClear={() => onStateChange({ ...state, query: "", page: 1 })}>
                No client&apos;s name or email matches “{state.query.trim()}”.
              </NoResults>
            ) : (
              <table className="at-table at-clients" role="table">
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader" scope="col">
                      Name <span className="at-count">({matching.length})</span>
                    </th>
                    <th role="columnheader" scope="col">
                      Email
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {rows.map((client) => (
                    <tr
                      key={client.id}
                      role="row"
                      onClick={rowClick(() => openClient(client.id))}
                    >
                      <td role="cell">
                        <RouteLink
                          route={{ view: "client", clientId: client.id }}
                          onNavigate={() => openClient(client.id)}
                          data-client-id={client.id}
                          className="at-client-name"
                        >
                          {client.fullName}
                        </RouteLink>
                      </td>
                      <td role="cell">{client.email}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <TablePagination
              page={page}
              pageCount={pageCount}
              total={matching.length}
              noun={["client", "clients"]}
              onPageChange={(next) => onStateChange({ ...state, page: next })}
            />
          </>
        )}
      </div>
    </div>
  );
}
