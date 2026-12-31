"use client";

import React, { useState } from "react";
import { Check, CheckCircle2, Lock } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import {
  ENGAGEMENT_NOTE,
  PLANS,
  PRICING_NOTE,
  RECURRING_TERMS,
  formatPlanPrice,
  type PlanId,
} from "@/lib/billing/plans";

/** Choose a service, read what it costs and includes, then confirm. */
export function HireAttorneyDialog({
  matterId,
  initialPlan = "guided",
  onClose,
}: {
  matterId?: string;
  initialPlan?: PlanId;
  onClose: () => void;
}) {
  const [planId, setPlanId] = useState<PlanId>(initialPlan);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requested, setRequested] = useState(false);
  const plan = PLANS.find((p) => p.id === planId)!;

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId, matterId, confirmed: agreed }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        url?: string;
        requested?: boolean;
        error?: string;
      };
      if (res.ok && data.url) {
        window.location.assign(data.url);
        return;
      }
      if (res.ok && data.requested) setRequested(true);
      else setError(data.error || "We couldn't send your request. You have not been charged.");
    } catch {
      setError("We couldn't reach the server. You have not been charged. Please try again.");
    }
    setBusy(false);
  }

  if (requested) {
    return (
      <Dialog title="Request received" onClose={onClose}>
        <div role="status" className="sh-sent">
          <CheckCircle2 aria-hidden="true" />
          <p>
            Our team has your request for <strong>{plan.name}</strong> and will contact you to
            arrange it. Online payment isn&apos;t open yet, so you have not been charged.
          </p>
          <button type="button" onClick={onClose} className="lot-btn lot-btn-primary at-btn">
            Done
          </button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      title="Hire an Attorney"
      subtitle="Your account already includes Level 1. Nothing is charged, and nobody is contacted, until you confirm."
      wide
      busy={busy}
      onClose={onClose}
    >
      <form onSubmit={confirm} className="hr-form">
        <fieldset className="hr-plans">
          <legend className="sr-only">Choose a service</legend>
          {PLANS.map((p) => (
            <label key={p.id} className={p.id === planId ? "chosen" : undefined}>
              <input
                type="radio"
                name="plan"
                checked={p.id === planId}
                onChange={() => {
                  setPlanId(p.id);
                  setAgreed(false);
                }}
              />
              <span className="hr-level">Level {p.level}</span>
              <span className="hr-name">{p.name}</span>
              <span className="hr-price">
                <strong>{formatPlanPrice(p)}</strong> per month
              </span>
              <span>{p.summary}</span>
            </label>
          ))}
        </fieldset>
        <div className="hr-detail">
          <h3>What {plan.name} includes</h3>
          <ul>
            {plan.included.map((i) => (
              <li key={i}>
                <Check aria-hidden="true" />
                {i}
              </li>
            ))}
          </ul>
          {plan.notIncluded && <p>{plan.notIncluded}</p>}
        </div>
        <p className="cp-notice warn">
          <span>{ENGAGEMENT_NOTE}</span>
        </p>
        <p className="cp-quiet">
          {PRICING_NOTE} {RECURRING_TERMS} <a href="/legal#engagement">Engagement terms</a>
        </p>
        <label className="cp-check">
          <input
            type="checkbox"
            required
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
          />
          I agree to {formatPlanPrice(plan)} per month, renewing until I cancel.
        </label>
        {error && (
          <p role="alert" className="ad-inline-error">
            {error}
          </p>
        )}
        <div className="ad-dialog-actions">
          <button type="button" disabled={busy} onClick={onClose} className="lot-btn lot-btn-ghost at-btn">
            Not now
          </button>
          <button type="submit" disabled={busy || !agreed} className="lot-btn lot-btn-primary at-btn">
            <Lock className="h-4 w-4" aria-hidden="true" />
            {busy ? "Opening…" : "Continue"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
