"use client";

import React from "react";
import type { AttorneyRoute } from "@/lib/attorney/practice";
import type { MatterQueueItem, UserAccount, UserPreferences } from "@/lib/domain/types";
import { AttorneyClientCaseList } from "./AttorneyClientCaseList";
import {
  AttorneyClientDirectory,
  type DirectoryState,
} from "./AttorneyClientDirectory";
import { CaseDashboardView, type CaseSearchState } from "./CaseDashboardView";

interface AttorneyDashboardViewProps {
  user: UserAccount;
  route: AttorneyRoute;
  queue: MatterQueueItem[];
  loading: boolean;
  loadFailed: boolean;
  search: CaseSearchState;
  onSearch: (state: CaseSearchState) => void;
  directory: DirectoryState;
  onDirectoryChange: (state: DirectoryState) => void;
  onNavigate: (route: AttorneyRoute) => void;
  onDeleteCase: (matterId: string) => Promise<void>;
  onSharingChanged: () => void;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => Promise<boolean>;
}

/** Every case, the client list, or one client's cases. */
export function AttorneyDashboardView({
  user,
  route,
  queue,
  loading,
  loadFailed,
  search,
  onSearch,
  directory,
  onDirectoryChange,
  onNavigate,
  onDeleteCase,
  onSharingChanged,
  onUpdatePreferences,
}: AttorneyDashboardViewProps) {
  if (route.view === "client") {
    return (
      <AttorneyClientCaseList
        key={route.clientId}
        user={user}
        clientId={route.clientId}
        queue={queue}
        loading={loading}
        loadFailed={loadFailed}
        onNavigate={onNavigate}
        onDeleteCase={onDeleteCase}
        onSharingChanged={onSharingChanged}
      />
    );
  }

  if (route.view === "cases") {
    return (
      <CaseDashboardView
        user={user}
        queue={queue}
        loading={loading}
        loadFailed={loadFailed}
        onNavigate={onNavigate}
        onDeleteCase={onDeleteCase}
        onUpdatePreferences={onUpdatePreferences}
        counsel={{ search, onSearch, onSharingChanged }}
      />
    );
  }

  return (
    <AttorneyClientDirectory
      queue={queue}
      loading={loading}
      loadFailed={loadFailed}
      state={directory}
      onStateChange={onDirectoryChange}
      onNavigate={onNavigate}
    />
  );
}
