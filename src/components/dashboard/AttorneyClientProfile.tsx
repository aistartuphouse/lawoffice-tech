"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import type { ClientProfile, LinkedClient } from "@/lib/domain/types";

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

  return (
    <section className="lot-panel at-panel at-profile at-client" aria-label="Client information">
      <div className="at-identity">
        {profile?.avatarDataUrl && (
          <span className="lot-avatar gold at-avatar" aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={profile.avatarDataUrl} alt="" className="h-full w-full object-cover" />
          </span>
        )}
        <div className="min-w-0">
          <div className="at-name-row">
            <h1 ref={headingRef} tabIndex={-1}>
              {client.fullName}
            </h1>
          </div>
          <p className="at-email">{client.email}</p>
        </div>
      </div>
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
