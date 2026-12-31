"use client";

import React from "react";
import type { ConnectionStatus } from "@/app/api/admin/status/route";
import { useAdminFetch } from "./useAdminFetch";

/** Which outside services this server is set up to use. */
export function Connections() {
  const { data, status } = useAdminFetch<{ connections: ConnectionStatus[] }>("/api/admin/status");
  return (
    <section className="lot-panel at-panel cn" aria-labelledby="connections-title">
      <h2 id="connections-title">Connections</h2>
      {!data && <p role={status === "failed" ? "alert" : "status"}>{status === "failed" ? "The status couldn't be loaded." : "Loading…"}</p>}
      <ul>
        {data?.connections.map((c) => (
          <li key={c.name}>
            <div>
              <strong>{c.name}</strong>
              <p>{c.detail}</p>
            </div>
            <span className={`cp-status ${c.ready ? "ok" : ""}`}>
              <i aria-hidden="true" />
              {c.ready ? "Set up" : "Not set up"}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
