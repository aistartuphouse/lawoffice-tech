"use client";

import React, { useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Check } from "lucide-react";
import { BalanceLoader } from "@/components/ui/Brand";
import { NoResults } from "@/components/ui/NoResults";
import { ClientSearchBar } from "@/components/dashboard/ClientSearchBar";
import { rowClick } from "@/components/dashboard/RouteLink";
import { TablePagination } from "@/components/dashboard/TablePagination";
import {
  ROLE_LABEL,
  type AdminRoute,
  type DirectoryUser,
  type SortDirection,
  type UserPage,
  type UserSort,
} from "@/lib/admin/directory";
import { LEVELS, type ServiceLevel } from "@/lib/billing/plans";
import { STAFF_DUTIES, dutyOf, isDeskStaff } from "@/lib/auth/duties";
import type { StaffDuty, UserRole } from "@/lib/domain/types";
import { AdminLink } from "./AdminNavigation";
import { ConfirmDialog, nowRole } from "./AdminUserActions";
import { PickMenu } from "./PickMenu";
import { sendAdminChange, useAdminFetch, useSettledUrl } from "./useAdminFetch";

/** What to put back when the administrator returns to the list. */
export interface UserDirectoryState {
  query: string;
  sort: UserSort;
  direction: SortDirection;
  page: number;
  scrollY: number;
  openedUserId?: string;
  /** The rows last on screen, shown again at once and then brought up to date. */
  lastPage?: UserPage;
}

export const EMPTY_DIRECTORY: UserDirectoryState = {
  query: "",
  sort: "name",
  direction: "asc",
  page: 1,
  scrollY: 0,
};

const COLUMNS: Array<[UserSort, string]> = [
  ["name", "Name"],
  ["company", "Company"],
  ["email", "Email"],
  ["role", "Role"],
  ["level", "Level"],
];

/** Every role on offer. Staff are listed by what they are here to do. */
type Job = Exclude<UserRole, "staff"> | StaffDuty;
const JOB = Object.fromEntries([
  ...(["client", "attorney", "admin"] as const).map((role) => [role, { role }]),
  ...STAFF_DUTIES.map((d) => [d.id, { role: "staff", staffDuty: d.id }]),
]) as Record<Job, { role: UserRole; staffDuty?: StaffDuty }>;
const JOB_OPTIONS: Array<[Job, string]> = [
  ["client", ROLE_LABEL.client],
  ["attorney", ROLE_LABEL.attorney],
  ...STAFF_DUTIES.map((d): [Job, string] => [d.id, `Staff: ${d.label}`]),
  ["admin", ROLE_LABEL.admin],
];
const jobOf = (user: DirectoryUser): Job => (user.role === "staff" ? dutyOf(user)! : user.role);
/** An administrator opens every case. The help and billing desks lose the ones they had. */
const needsConfirming = (job: Job) => job === "admin" || isDeskStaff({ ...JOB[job] });

interface AdminUserDirectoryProps {
  currentUserId: string;
  state: UserDirectoryState;
  onStateChange: (state: UserDirectoryState) => void;
  onNavigate: (route: AdminRoute) => void;
}

export function AdminUserDirectory({
  currentUserId,
  state,
  onStateChange,
  onNavigate,
}: AdminUserDirectoryProps) {
  const query = state.query.trim();
  const params = new URLSearchParams({
    page: String(state.page),
    sort: state.sort,
    direction: state.direction,
  });
  if (query) params.set("search", query);
  const { data, status, reload } = useAdminFetch<UserPage>(
    useSettledUrl(`/api/admin/users?${params}`, query),
    state.lastPage
  );
  const [changed, setChanged] = useState<string>();
  const [failed, setFailed] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  /** A role that opens or closes cases to someone is confirmed first. */
  const [confirming, setConfirming] = useState<{ user: DirectoryUser; job: Job } | null>(null);

  async function save(user: DirectoryUser, change: Record<string, unknown>, message: string) {
    setSaving(user.id);
    setFailed(null);
    setChanged(undefined);
    const error = await sendAdminChange("/api/admin/users", "PATCH", { userId: user.id, ...change });
    setSaving(null);
    if (error) setFailed(error);
    else {
      setChanged(message);
      void reload();
    }
    return error;
  }
  const saveJob = (user: DirectoryUser, job: Job) => {
    const { role, staffDuty } = JOB[job];
    return save(user, { role, staffDuty }, nowRole(user.fullName, role));
  };

  const listRef = useRef<HTMLDivElement>(null);
  // The search is on screen before this script runs. Keep anything that was
  // typed on a slow connection instead of clearing it.
  useLayoutEffect(() => {
    const typed =
      listRef.current?.querySelector<HTMLInputElement>('input[type="search"]')?.value ?? "";
    if (typed !== state.query) onStateChange({ ...state, query: typed, page: 1 });
    // Only once, when the list appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Coming back from a user: same place in the list, same row in focus.
  useLayoutEffect(() => {
    if (!state.openedUserId) return;
    listRef.current
      ?.querySelector<HTMLElement>(
        `[data-user-id="${CSS.escape(state.openedUserId)}"]`
      )
      ?.focus({ preventScroll: true });
    window.scrollTo({ top: state.scrollY, behavior: "instant" });
    // Only when the list appears, not while it is being used.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openUser(userId: string) {
    onStateChange({
      ...state,
      page: data?.page ?? state.page,
      scrollY: window.scrollY,
      openedUserId: userId,
      lastPage: data,
    });
    onNavigate({ view: "user", userId });
  }

  return (
    <div className="at-directory">
      <div className="at-head">
        <h1 className="lot-view-title at-title">Admin Dashboard</h1>
        {data && (
          <p className="at-total" role="status">
            {data.total} {data.total === 1 ? "user" : "users"}
          </p>
        )}
      </div>

      {changed && (
        <div role="status" className="at-notice">
          <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{changed}</span>
          <button type="button" onClick={() => setChanged(undefined)} className="at-link">
            Dismiss
          </button>
        </div>
      )}

      {failed && !confirming && (
        <p role="alert" className="ad-inline-error">
          {failed}
        </p>
      )}

      <div ref={listRef} className="lot-panel at-panel at-directory-panel">
        <ClientSearchBar
          value={state.query}
          placeholder="Search by name, company or email"
          onChange={(next) => onStateChange({ ...state, query: next, page: 1 })}
        />
        {status === "failed" && data && (
          <p role="alert" className="ad-inline-error">
            We couldn&apos;t update this list.{" "}
            <button type="button" onClick={() => void reload()} className="at-link">
              Try again
            </button>
          </p>
        )}

        {!data ? (
          status === "failed" ? (
            <div className="at-state" role="alert">
              <h2>Users unavailable</h2>
              <p>We couldn&apos;t load the user directory.</p>
              <button
                type="button"
                onClick={() => void reload()}
                className="lot-btn lot-btn-ghost at-btn"
              >
                Try again
              </button>
            </div>
          ) : (
            <div className="at-state" role="status">
              <BalanceLoader />
              <p>Loading users…</p>
            </div>
          )
        ) : (
          <>
            {data.total === 0 ? (
              <NoResults clearLabel="Show everyone" onClear={() => onStateChange(EMPTY_DIRECTORY)} />
            ) : (
              <table
                className="at-table at-clients ad-users"
                role="table"
                aria-busy={status === "loading"}
              >
                <thead role="rowgroup">
                  <tr role="row">
                    {COLUMNS.map(([id, label]) => {
                      const active = state.sort === id;
                      const Icon = !active
                        ? ArrowUpDown
                        : state.direction === "asc"
                          ? ArrowUp
                          : ArrowDown;
                      return (
                        <th
                          key={id}
                          role="columnheader"
                          scope="col"
                          aria-sort={
                            !active
                              ? undefined
                              : state.direction === "asc"
                                ? "ascending"
                                : "descending"
                          }
                        >
                          <button
                            type="button"
                            className="at-sort"
                            onClick={() =>
                              onStateChange({
                                ...state,
                                sort: id,
                                direction: active && state.direction === "asc" ? "desc" : "asc",
                                page: 1,
                              })
                            }
                          >
                            {label}
                            <Icon aria-hidden="true" />
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {data.users.map((user) => (
                    <tr
                      key={user.id}
                      role="row"
                      onClick={rowClick(() => openUser(user.id))}
                    >
                      <td role="cell">
                        <AdminLink
                          route={{ view: "user", userId: user.id }}
                          onNavigate={() => openUser(user.id)}
                          data-user-id={user.id}
                          className="at-client-name"
                        >
                          {user.fullName}
                        </AdminLink>
                      </td>
                      <td role="cell" data-label="Company">
                        {user.organization || <span className="at-none">None</span>}
                      </td>
                      <td role="cell">{user.email}</td>
                      <td role="cell">
                        {/* Your own role can't be changed, and once there is an owner only they can change others'. */}
                        {data.managedByViewer && user.id !== currentUserId ? (
                          <PickMenu
                            text={ROLE_LABEL[user.role]}
                            label={`${ROLE_LABEL[user.role]}. Change ${user.fullName}'s role`}
                            note="They will be signed out."
                            value={jobOf(user)}
                            options={JOB_OPTIONS}
                            busy={saving === user.id}
                            onPick={(job) =>
                              needsConfirming(job) ? setConfirming({ user, job }) : void saveJob(user, job)
                            }
                          />
                        ) : (
                          ROLE_LABEL[user.role]
                        )}
                        {!user.isActive && (
                          <span className="ad-off"> · Deactivated</span>
                        )}
                      </td>
                      <td role="cell">
                        {user.level && (
                          <PickMenu<ServiceLevel>
                            text={`${user.level.level}. ${user.level.name}`}
                            label={`Level ${user.level.level}, ${user.level.name}. Change ${user.fullName}'s level`}
                            note={
                              user.level.paidLevel > 1
                                ? `Pays for ${user.level.paidName}. That stays the same.`
                                : "This doesn't start any charges."
                            }
                            value={user.level.level}
                            options={LEVELS.map((l) => [l.level, `${l.level}. ${l.name}`] as const)}
                            busy={saving === user.id}
                            className="end"
                            onPick={(level) =>
                              void save(
                                user,
                                { level },
                                `${user.fullName} is now on level ${level}, ${LEVELS.find((l) => l.level === level)!.name}.`
                              )
                            }
                          />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <TablePagination
              page={data.page}
              pageCount={data.pageCount}
              total={data.total}
              noun={["user", "users"]}
              onPageChange={(page) => onStateChange({ ...state, page })}
            />
          </>
        )}
      </div>
      {confirming && (
        <ConfirmDialog
          title={confirming.job === "admin" ? "Make them an administrator?" : "Change role?"}
          confirmLabel={confirming.job === "admin" ? "Make administrator" : "Change role"}
          change={() => saveJob(confirming.user, confirming.job)}
          onClose={() => {
            setFailed(null);
            setConfirming(null);
          }}
          onDone={() => setConfirming(null)}
        >
          {confirming.job === "admin"
            ? `${confirming.user.fullName} will be able to open every case and manage client accounts.`
            : `${confirming.user.fullName} will lose access to every case they were added to.`}{" "}
          They will be signed out and must sign in again.
        </ConfirmDialog>
      )}
    </div>
  );
}
