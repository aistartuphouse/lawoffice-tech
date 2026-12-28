"use client";

import React, { useLayoutEffect, useRef } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Loader2 } from "lucide-react";
import { ClientSearchBar } from "@/components/dashboard/ClientSearchBar";
import { rowClick } from "@/components/dashboard/RouteLink";
import { TablePagination } from "@/components/dashboard/TablePagination";
import {
  ROLE_LABEL,
  type AccountStatus,
  type AdminRoute,
  type SortDirection,
  type UserPage,
  type UserSort,
} from "@/lib/admin/directory";
import type { UserRole } from "@/lib/domain/types";
import { AdminFilter } from "./AdminFilter";
import { AdminLink } from "./AdminNavigation";
import { useAdminFetch, useSettledUrl } from "./useAdminFetch";

/** What to put back when the administrator returns to the list. */
export interface UserDirectoryState {
  query: string;
  role: UserRole | "";
  status: AccountStatus | "";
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
  role: "",
  status: "",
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
];

const ROLE_OPTIONS = [
  ["", "All users"],
  ["attorney", "Attorneys"],
  ["client", "Clients"],
  ["staff", "Staff"],
  ["admin", "Administrators"],
] as const;

const STATUS_OPTIONS = [
  ["", "Any status"],
  ["active", "Active"],
  ["inactive", "Deactivated"],
] as const;

interface AdminUserDirectoryProps {
  state: UserDirectoryState;
  onStateChange: (state: UserDirectoryState) => void;
  onNavigate: (route: AdminRoute) => void;
}

export function AdminUserDirectory({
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
  if (state.role) params.set("role", state.role);
  if (state.status) params.set("status", state.status);
  const { data, status, reload } = useAdminFetch<UserPage>(
    useSettledUrl(`/api/admin/users?${params}`, query),
    state.lastPage
  );
  const filtered = Boolean(query || state.role || state.status);

  const listRef = useRef<HTMLDivElement>(null);
  // The controls are on screen before this script runs. Keep anything that was
  // typed or chosen on a slow connection instead of clearing it.
  useLayoutEffect(() => {
    const valueOf = (selector: string) =>
      listRef.current?.querySelector<HTMLInputElement | HTMLSelectElement>(selector)
        ?.value ?? "";
    const early = {
      query: valueOf('input[type="search"]'),
      role: valueOf('select[name="role"]') as UserDirectoryState["role"],
      status: valueOf('select[name="status"]') as UserDirectoryState["status"],
    };
    if (
      early.query !== state.query ||
      early.role !== state.role ||
      early.status !== state.status
    ) {
      onStateChange({ ...state, ...early, page: 1 });
    }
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

      <div ref={listRef} className="lot-panel at-panel at-directory-panel">
        <ClientSearchBar
          value={state.query}
          placeholder="Search by name, company or email"
          onChange={(next) => onStateChange({ ...state, query: next, page: 1 })}
        />
        <div className="ad-filters">
          <AdminFilter
            label="Role"
            name="role"
            value={state.role}
            options={ROLE_OPTIONS}
            onChange={(role) => onStateChange({ ...state, role, page: 1 })}
          />
          <AdminFilter
            label="Status"
            name="status"
            value={state.status}
            options={STATUS_OPTIONS}
            onChange={(next) => onStateChange({ ...state, status: next, page: 1 })}
          />
          {filtered && (
            <button
              type="button"
              className="at-link"
              onClick={() => onStateChange(EMPTY_DIRECTORY)}
            >
              Clear all
            </button>
          )}
        </div>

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
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              <p>Loading users…</p>
            </div>
          )
        ) : (
          <>
            {data.total === 0 ? (
              <div className="at-state">
                <h2>No matching users</h2>
                <p>No account matches this search and these filters.</p>
              </div>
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
                        {ROLE_LABEL[user.role]}
                        {!user.isActive && (
                          <span className="ad-off"> · Deactivated</span>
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
    </div>
  );
}
