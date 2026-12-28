"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type FetchStatus = "loading" | "ready" | "failed" | "not_found";

/**
 * Loads an administrator endpoint and keeps the last answer on screen while a
 * new one is on its way. The server decides who may see it.
 */
export function useAdminFetch<T>(url: string, initial?: T) {
  const [data, setData] = useState<T | undefined>(initial);
  const [status, setStatus] = useState<FetchStatus>("loading");
  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    setStatus("loading");
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (request !== latest.current) return;
      if (res.status === 401) {
        window.location.assign("/login?next=/portal");
        return;
      }
      if (res.status === 404) {
        setStatus("not_found");
        return;
      }
      if (!res.ok) throw new Error(`status ${res.status}`);
      const body = (await res.json()) as T;
      if (request !== latest.current) return;
      setData(body);
      setStatus("ready");
    } catch (err) {
      if (request !== latest.current) return;
      console.error(`[admin] Failed loading ${url.split("?")[0]}:`, err);
      setStatus("failed");
    }
  }, [url]);

  useEffect(() => {
    void load();
    return () => {
      latest.current++;
    };
  }, [load]);

  return { data, status, reload: load };
}

/** Waits for a pause in typing, but lets every other change through at once. */
export function useSettledUrl(url: string, query: string): string {
  const [settled, setSettled] = useState(url);
  const settledQuery = useRef(query);
  useEffect(() => {
    const wait = settledQuery.current === query ? 0 : 250;
    const timer = setTimeout(() => {
      settledQuery.current = query;
      setSettled(url);
    }, wait);
    return () => clearTimeout(timer);
  }, [url, query]);
  return settled;
}

/** Sends a change to the server. Resolves to an error message, or null. */
export async function sendAdminChange(
  url: string,
  method: "POST" | "PATCH" | "DELETE",
  body?: unknown
): Promise<string | null> {
  try {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    return data.error || "Something went wrong. Please try again.";
  } catch {
    return "Could not reach the server. Please try again.";
  }
}
