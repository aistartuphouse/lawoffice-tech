"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import type { ClientProfile, LinkedClient } from "@/lib/domain/types";
import { formatTimestampDay } from "@/lib/attorney/practice";

type ProfileStatus = "loading" | "ready" | "failed" | "not_found";

/** Loads one client's account details; the server decides who may see them. */
export function useClientProfile(clientId: string) {
  const [profile, setProfile] = useState<ClientProfile>();
  const [status, setStatus] = useState<ProfileStatus>("loading");

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setStatus("loading");
      try {
        const res = await fetch(`/api/clients/${encodeURIComponent(clientId)}`, {
          cache: "no-store",
          signal,
        });
        if (res.status === 401) {
          window.location.assign("/login?next=/portal");
          return;
        }
        if (res.status === 404 || res.status === 403) {
          setStatus("not_found");
          return;
        }
        const data = (await res.json()) as { client?: ClientProfile };
        if (!res.ok || !data.client) throw new Error(`status ${res.status}`);
        setProfile(data.client);
        setStatus("ready");
      } catch (err) {
        if (signal?.aborted) return;
        console.error("[AttorneyClientProfile] Failed loading client:", err);
        setStatus("failed");
      }
    },
    [clientId]
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  return { profile, status, retry: () => void load() };
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return (parts[0] ?? "?").slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

interface AttorneyClientProfileProps {
  client: LinkedClient;
  profile?: ClientProfile;
  status: ProfileStatus;
  onRetry: () => void;
}

export function AttorneyClientProfile({
  client,
  profile,
  status,
  onRetry,
}: AttorneyClientProfileProps) {
  // Screen readers and the keyboard start at the client that was just opened.
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  const accountDate = (timestamp: string | undefined, none: string) =>
    profile
      ? (timestamp && formatTimestampDay(timestamp)) || none
      : status === "failed"
      ? "Unavailable"
      : "Loading…";

  return (
    <section className="lot-panel at-panel at-profile" aria-label="Client information">
      <div className="at-identity">
        <span className="lot-avatar gold at-avatar" aria-hidden="true">
          {profile?.avatarDataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={profile.avatarDataUrl}
              alt=""
              className="h-full w-full object-cover"
            />
          ) : (
            initialsOf(client.fullName)
          )}
        </span>
        <div className="min-w-0">
          <div className="at-name-row">
            <h1 ref={headingRef} tabIndex={-1}>
              {client.fullName}
            </h1>
            {profile && (
              <span className={`at-status${profile.isActive ? " ok" : ""}`}>
                {profile.isActive ? "Active" : "Deactivated"}
              </span>
            )}
          </div>
          <p className="at-email">{client.email}</p>
        </div>
      </div>
      <dl className="at-fact">
        <dt>Registered</dt>
        <dd>{accountDate(profile?.createdAt, "Not recorded")}</dd>
      </dl>
      <dl className="at-fact">
        <dt>Last Login</dt>
        <dd>{accountDate(profile?.lastLoginAt, "None recorded")}</dd>
      </dl>
      {status === "failed" && (
        <p role="alert" className="at-profile-error">
          We couldn&apos;t load this client&apos;s account details.{" "}
          <button type="button" onClick={onRetry} className="at-link">
            Try again
          </button>
        </p>
      )}
    </section>
  );
}
