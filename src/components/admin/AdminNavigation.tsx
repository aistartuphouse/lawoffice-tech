"use client";

import React from "react";
import {
  Activity,
  ArrowLeft,
  Briefcase,
  Building2,
  ChevronDown,
  ChevronRight,
  CreditCard,
  FolderOpen,
  Headphones,
  Scale,
  ShieldCheck,
  TrendingUp,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { Leaves } from "@/components/ui/Leaves";
import { useDismissableMenu } from "@/components/client/useDismissableMenu";
import { PortalLink } from "@/components/dashboard/RouteLink";
import {
  ADMIN_TOOLS,
  adminHref,
  type AdminRoute,
  type AdminTool,
} from "@/lib/admin/directory";

interface AdminLinkProps
  extends Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href"> {
  route: AdminRoute;
  onNavigate: (route: AdminRoute) => void;
}

/** A link to another administrator screen. */
export function AdminLink({ route, onNavigate, ...rest }: AdminLinkProps) {
  return (
    <PortalLink
      {...rest}
      href={adminHref(route)}
      onFollow={() => onNavigate(route)}
    />
  );
}

/* ---------- Tools menu ---------- */

const TOOL_ICON: Record<AdminTool, LucideIcon> = {
  executive: Building2,
  cases: FolderOpen,
  mine: Briefcase,
  security: ShieldCheck,
  telemetry: Activity,
  purchases: CreditCard,
  sales: TrendingUp,
  support: Headphones,
  network: Scale,
};

const TOOL_GROUPS = [...new Set(ADMIN_TOOLS.map((t) => t.group))];

export function AdminToolsMenu({
  current,
  isOwner,
  onNavigate,
}: {
  current?: AdminRoute;
  /** Super administrators also manage the people who work here. */
  isOwner: boolean;
  onNavigate: (route: AdminRoute) => void;
}) {
  const { open, setOpen, rootRef, triggerRef, onMenuKeyDown } =
    useDismissableMenu();
  const item = (route: AdminRoute, label: string, Icon: LucideIcon) => (
    <AdminLink
      key={label}
      role="menuitem"
      route={route}
      aria-current={
        current && adminHref(current) === adminHref(route) ? "page" : undefined
      }
      onNavigate={(next) => {
        setOpen(false);
        onNavigate(next);
      }}
      className="cp-menu-item"
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
      {label}
    </AdminLink>
  );

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Admin tools"
        onClick={() => setOpen((v) => !v)}
        className="ad-tools-trigger"
      >
        <Wrench className="h-4 w-4" aria-hidden="true" />
        <span>Admin Tools</span>
        <ChevronDown
          className={`cp-chevron${open ? " open" : ""}`}
          aria-hidden="true"
        />
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Admin tools"
          onKeyDown={onMenuKeyDown}
          className="cp-menu cp-menu-right ad-tools-menu ja-dropdown-in"
        >
          <Leaves like="menu" />
          {item({ view: "directory" }, "Admin Dashboard", Users)}
          {TOOL_GROUPS.filter((g) => isOwner || g !== "Executive").map((group) => (
            <div key={group} role="group" aria-label={group}>
              <p className="ad-menu-group" aria-hidden="true">
                {group}
              </p>
              {ADMIN_TOOLS.filter((t) => t.group === group).map((t) =>
                item({ view: "tool", tool: t.id }, t.label, TOOL_ICON[t.id])
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- Breadcrumbs ---------- */

interface AdminBreadcrumbsProps {
  /** Between "Admin Dashboard" and the current page. */
  trail?: Array<{ label: string; route: AdminRoute }>;
  current: string;
  showBack?: boolean;
  onNavigate: (route: AdminRoute) => void;
}

export function AdminBreadcrumbs({
  trail = [],
  current,
  showBack = true,
  onNavigate,
}: AdminBreadcrumbsProps) {
  const directory: AdminRoute = { view: "directory" };
  return (
    <div className="at-crumbs">
      <nav aria-label="Breadcrumb">
        <ol>
          {[{ label: "Admin Dashboard", route: directory }, ...trail].map(
            ({ label, route }, i) => (
              <li
                key={label}
                className={i === 0 && trail.length > 0 ? "at-crumb-root" : undefined}
              >
                <AdminLink route={route} onNavigate={onNavigate}>
                  {label}
                </AdminLink>
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </li>
            )
          )}
          <li aria-current="page">{current}</li>
        </ol>
      </nav>
      {showBack && (
        <AdminLink route={directory} onNavigate={onNavigate} className="at-link">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Users
        </AdminLink>
      )}
    </div>
  );
}
