"use client";

import React from "react";
import type { AttorneyRoute } from "@/lib/attorney/practice";
import type { MatterQueueItem, UserAccount } from "@/lib/domain/types";
import { AttorneyClientCaseList } from "./AttorneyClientCaseList";
import {
  AttorneyClientDirectory,
  type DirectoryState,
} from "./AttorneyClientDirectory";

interface AttorneyDashboardViewProps {
  user: UserAccount;
  route: AttorneyRoute;
  queue: MatterQueueItem[];
  loading: boolean;
  loadFailed: boolean;
  directory: DirectoryState;
  onDirectoryChange: (state: DirectoryState) => void;
  onNavigate: (route: AttorneyRoute) => void;
  onDeleteCase: (matterId: string) => Promise<void>;
  onSharingChanged: () => void;
}

/** My Clients, or one client's cases. */
export function AttorneyDashboardView({
  user,
  route,
  queue,
  loading,
  loadFailed,
  directory,
  onDirectoryChange,
  onNavigate,
  onDeleteCase,
  onSharingChanged,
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
