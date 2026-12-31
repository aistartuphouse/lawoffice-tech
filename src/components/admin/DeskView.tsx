"use client";

import React, { useState } from "react";
import { dutyOf } from "@/lib/auth/duties";
import type { UserAccount } from "@/lib/domain/types";
import { Purchases, Support } from "./AdminToolsView";
import { CaseTeams } from "./CaseTeams";

/** For support and billing staff, who help clients without opening their cases. */
export function DeskView({ user }: { user: UserAccount }) {
  const billing = dutyOf(user) === "billing";
  const [part, setPart] = useState<"requests" | "cases">("requests");
  return (
    <div>
      <div className="at-head">
        <h1 className="lot-view-title at-title">{billing ? "Plans and payments" : part === "cases" ? "Assigned cases" : "Contact requests"}</h1>
      </div>
      {billing ? (
        <Purchases />
      ) : (
        <>
          <div className="cq-filters dk-parts" role="group" aria-label="Show">
            {(
              [
                ["requests", "Contact requests"],
                ["cases", "Assigned cases"],
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={part === id} onClick={() => setPart(id)}>
                {label}
              </button>
            ))}
          </div>
          {part === "cases" ? <CaseTeams /> : <Support />}
        </>
      )}
    </div>
  );
}
