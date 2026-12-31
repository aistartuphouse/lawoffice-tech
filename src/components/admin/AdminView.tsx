"use client";

import React from "react";
import { AttorneyCaseQueue } from "@/components/dashboard/AttorneyCaseQueue";
import { adminHref, type AdminRoute } from "@/lib/admin/directory";
import type { MatterQueueItem, UserAccount } from "@/lib/domain/types";
import { AdminBreadcrumbs } from "./AdminNavigation";
import { AdminToolsView } from "./AdminToolsView";
import { AdminUserCaseList, type UserCaseListState } from "./AdminUserCaseList";
import { AdminUserDirectory, type UserDirectoryState } from "./AdminUserDirectory";

interface AdminViewProps {
  currentUser: UserAccount;
  route: AdminRoute;
  /** Every case on the platform. Only loaded for the screens that list them. */
  queue: MatterQueueItem[];
  loadingQueue: boolean;
  directory: UserDirectoryState;
  onDirectoryChange: (state: UserDirectoryState) => void;
  caseList: UserCaseListState;
  onCaseListChange: (state: UserCaseListState) => void;
  onNavigate: (route: AdminRoute) => void;
  onDeleteCase: (matterId: string) => Promise<void>;
}

/** The list of users, one user's cases, or an administrative tool. */
export function AdminView({
  currentUser,
  route,
  queue,
  loadingQueue,
  directory,
  onDirectoryChange,
  caseList,
  onCaseListChange,
  onNavigate,
  onDeleteCase,
}: AdminViewProps) {
  const startNewCase = () => onNavigate({ view: "new" });
  const openCase = (matterId: string) => onNavigate({ view: "case", matterId });

  if (route.view === "user") {
    return (
      <AdminUserCaseList
        currentUser={currentUser}
        userId={route.userId}
        state={caseList}
        onStateChange={onCaseListChange}
        onNavigate={onNavigate}
      />
    );
  }

  if (route.view === "tool") {
    const { tool } = route;
    if (tool === "mine") {
      return (
        <div>
          <AdminBreadcrumbs current="My Workspace" onNavigate={onNavigate} />
          <AttorneyCaseQueue
            user={currentUser}
            queue={queue.filter((q) => q.matter.ownerUserId === currentUser.id)}
            loading={loadingQueue}
            caseHref={(matterId) => adminHref({ view: "case", matterId })}
            onStartNewCase={startNewCase}
            onOpenCase={openCase}
            onDeleteCase={onDeleteCase}
          />
        </div>
      );
    }
    return (
      <AdminToolsView
        key={tool}
        currentUser={currentUser}
        tool={tool}
        queue={queue}
        onNavigate={onNavigate}
        onOpenCase={openCase}
        onDeleteCase={onDeleteCase}
      />
    );
  }

  return (
    <AdminUserDirectory
      currentUserId={currentUser.id}
      state={directory}
      onStateChange={onDirectoryChange}
      onNavigate={onNavigate}
    />
  );
}
