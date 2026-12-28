"use client";

import React, { useEffect, useRef } from "react";
import { ROLE_LABEL, type AdminUserProfile as Profile } from "@/lib/admin/directory";
import { formatTimestampDay } from "@/lib/attorney/practice";
import type { UserAccount } from "@/lib/domain/types";
import { AdminUserActions } from "./AdminUserActions";

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return (parts[0] ?? "?").slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

interface AdminUserProfileProps {
  profile: Profile;
  currentUser: UserAccount;
  onAssignCase?: () => void;
  onChanged: (message: string) => void;
}

export function AdminUserProfile({
  profile,
  currentUser,
  onAssignCase,
  onChanged,
}: AdminUserProfileProps) {
  // Screen readers and the keyboard start at the user that was just opened.
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <section
      className="lot-panel at-panel at-profile ad-profile"
      aria-label="User information"
    >
      <div className="at-identity">
        <span className="lot-avatar at-avatar" aria-hidden="true">
          {profile.avatarDataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={profile.avatarDataUrl}
              alt=""
              className="h-full w-full object-cover"
            />
          ) : (
            initialsOf(profile.fullName)
          )}
        </span>
        <div className="min-w-0">
          <div className="at-name-row">
            <h1 ref={headingRef} tabIndex={-1}>
              {profile.fullName}
            </h1>
            <span className={`at-status${profile.isActive ? " ok" : ""}`}>
              {profile.isActive ? "Active" : "Deactivated"}
            </span>
          </div>
          <p className="at-email">{profile.email}</p>
        </div>
      </div>
      <dl className="at-fact">
        <dt>Company</dt>
        <dd>{profile.organization || "Not given"}</dd>
      </dl>
      <dl className="at-fact">
        <dt>Role</dt>
        <dd>{profile.isSuperAdmin ? "Super Admin" : ROLE_LABEL[profile.role]}</dd>
      </dl>
      <dl className="at-fact">
        <dt>Registered</dt>
        <dd>{formatTimestampDay(profile.createdAt) ?? "Unavailable"}</dd>
      </dl>
      <dl className="at-fact">
        <dt>Last Login</dt>
        <dd>
          {profile.lastLoginAt
            ? formatTimestampDay(profile.lastLoginAt) ?? "Unavailable"
            : "Never"}
        </dd>
      </dl>
      <AdminUserActions
        profile={profile}
        currentUser={currentUser}
        onAssignCase={onAssignCase}
        onChanged={onChanged}
      />
    </section>
  );
}
