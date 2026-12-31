import { asLevel, type PlanTerms, type ServiceLevel } from "@/lib/billing/plans";
import crypto from "node:crypto";
import { getDb } from "./db";

/* Assistant memory, contact requests, hiring requests and subscriptions. */

/* ---------- What Steve remembers ---------- */

export interface AssistantState {
  paused?: boolean;
  /** Questions the client chose to come back to. */
  skipped?: string[];
  /** Notification key to the situation that was acknowledged. */
  acknowledged?: Record<string, string>;
  /** The same, for notifications that were seen but still need doing. */
  read?: Record<string, string>;
}

/** Use "" as the case for things that aren't about one case. */
export async function getAssistantState(
  userId: string,
  matterId: string
): Promise<AssistantState> {
  const db = await getDb();
  const row = await db.get(
    "SELECT state_json FROM assistant_state WHERE user_id = ? AND matter_id = ?",
    userId,
    matterId
  );
  return row ? (JSON.parse(String(row.state_json)) as AssistantState) : {};
}

export async function saveAssistantState(
  userId: string,
  matterId: string,
  state: AssistantState
): Promise<void> {
  const db = await getDb();
  await db.run(
    `INSERT INTO assistant_state (user_id, matter_id, state_json, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, matter_id) DO UPDATE SET
       state_json = excluded.state_json, updated_at = excluded.updated_at`,
    userId,
    matterId,
    JSON.stringify(state),
    new Date().toISOString()
  );
}

/* ---------- Contact requests ---------- */

export interface SupportRequest {
  id: string;
  userId?: string;
  name: string;
  email: string;
  topic: string;
  message: string;
  status: "open" | "closed";
  /** Whether the email to the support address went out. */
  delivery: "sent" | "off" | "failed" | "not_sent";
  createdAt: string;
}

export async function insertSupportRequest(
  r: Pick<SupportRequest, "userId" | "name" | "email" | "topic" | "message">
): Promise<string> {
  const db = await getDb();
  const id = crypto.randomUUID();
  await db.run(
    `INSERT INTO support_requests (id, user_id, name, email, topic, message, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`,
    id,
    r.userId ?? null,
    r.name,
    r.email,
    r.topic,
    r.message,
    new Date().toISOString()
  );
  return id;
}

export async function setSupportDelivery(id: string, status: "sent" | "off" | "failed", error?: string): Promise<void> {
  const db = await getDb();
  await db.run(
    "UPDATE support_requests SET delivery_status = ?, delivery_error = ? WHERE id = ?",
    status,
    error ?? null,
    id
  );
}

export async function listSupportRequests(limit = 100): Promise<SupportRequest[]> {
  const db = await getDb();
  const rows = await db.all(
    "SELECT * FROM support_requests ORDER BY status DESC, created_at DESC LIMIT ?",
    limit
  );
  return rows.map((r) => ({
    id: String(r.id),
    userId: r.user_id ? String(r.user_id) : undefined,
    name: String(r.name),
    email: String(r.email),
    topic: String(r.topic),
    message: String(r.message),
    status: r.status === "closed" ? "closed" : "open",
    delivery: String(r.delivery_status ?? "not_sent") as SupportRequest["delivery"],
    createdAt: String(r.created_at),
  }));
}

export async function setSupportRequestStatus(
  id: string,
  status: "open" | "closed",
  handledBy: string
): Promise<boolean> {
  const db = await getDb();
  const res = await db.run(
    "UPDATE support_requests SET status = ?, handled_by_user_id = ?, handled_at = ? WHERE id = ?",
    status,
    handledBy,
    new Date().toISOString(),
    id
  );
  return Number(res.changes) > 0;
}

/* ---------- Requests for an attorney ---------- */

export type ServiceRequestStatus = "requested" | "checkout_started" | "paid" | "cancelled";

export interface ServiceRequest {
  id: string;
  userId: string;
  matterId?: string;
  planId: string;
  priceCents: number;
  status: ServiceRequestStatus;
  /** What was shown when they asked for it. */
  terms?: PlanTerms;
  createdAt: string;
  clientName?: string;
  clientEmail?: string;
}

const mapServiceRequest = (r: Record<string, unknown>): ServiceRequest => ({
  id: String(r.id),
  userId: String(r.user_id),
  matterId: r.matter_id ? String(r.matter_id) : undefined,
  planId: String(r.plan_id),
  priceCents: Number(r.price_cents),
  status: String(r.status) as ServiceRequestStatus,
  terms: r.terms_json ? (JSON.parse(String(r.terms_json)) as PlanTerms) : undefined,
  createdAt: String(r.created_at),
  clientName: r.full_name ? String(r.full_name) : undefined,
  clientEmail: r.email ? String(r.email) : undefined,
});

export async function insertServiceRequest(
  r: Pick<ServiceRequest, "userId" | "matterId" | "planId" | "priceCents" | "terms">
): Promise<ServiceRequest> {
  const db = await getDb();
  // Pressing the button twice, or coming back from the payment page, is one request.
  const same = (await listServiceRequests(r.userId)).find(
    (o) =>
      (o.status === "requested" || o.status === "checkout_started") &&
      o.planId === r.planId &&
      o.matterId === r.matterId &&
      o.priceCents === r.priceCents &&
      Date.now() - Date.parse(o.createdAt) < 30 * 60_000
  );
  if (same) return same;
  const now = new Date().toISOString();
  const created: ServiceRequest = {
    ...r,
    id: crypto.randomUUID(),
    status: "requested",
    createdAt: now,
  };
  await db.run(
    `INSERT INTO service_requests (id, user_id, matter_id, plan_id, price_cents, terms_json, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'requested', ?, ?)`,
    created.id,
    created.userId,
    created.matterId ?? null,
    created.planId,
    created.priceCents,
    created.terms ? JSON.stringify(created.terms) : null,
    now,
    now
  );
  return created;
}

export async function updateServiceRequest(
  id: string,
  status: ServiceRequestStatus,
  checkoutSessionId?: string
): Promise<void> {
  const db = await getDb();
  await db.run(
    `UPDATE service_requests SET status = ?, checkout_session_id = COALESCE(?, checkout_session_id),
       updated_at = ? WHERE id = ?`,
    status,
    checkoutSessionId ?? null,
    new Date().toISOString(),
    id
  );
}

export async function listServiceRequests(userId?: string): Promise<ServiceRequest[]> {
  const db = await getDb();
  const rows = await db.all(
    `SELECT s.*, u.full_name, u.email FROM service_requests s
     LEFT JOIN users u ON u.id = s.user_id
     ${userId ? "WHERE s.user_id = ?" : ""}
     ORDER BY s.created_at DESC LIMIT 100`,
    ...(userId ? [userId] : [])
  );
  return rows.map(mapServiceRequest);
}

/** The terms shown with a request, if it was for this plan. */
export async function getServiceTerms(requestId?: string, planId?: string): Promise<PlanTerms | undefined> {
  if (!requestId) return undefined;
  const db = await getDb();
  const row = await db.get("SELECT terms_json FROM service_requests WHERE id = ? AND plan_id = ?", requestId, planId ?? "");
  return row?.terms_json ? (JSON.parse(String(row.terms_json)) as PlanTerms) : undefined;
}

/* ---------- Subscriptions ---------- */

export interface Subscription {
  userId: string;
  planId?: string;
  status: string;
  stripeCustomerId?: string;
  stripeSubscriptionId?: string;
  currentPeriodEnd?: string;
  cancelAtPeriodEnd: boolean;
  /** How the last payment went, when Stripe has said. */
  paymentStatus?: "paid" | "failed" | "action_required";
  /** What they agreed to when they bought it. */
  terms?: PlanTerms;
}

const mapSubscription = (r: Record<string, unknown>): Subscription => ({
  userId: String(r.user_id),
  planId: r.plan_id ? String(r.plan_id) : undefined,
  status: String(r.status),
  stripeCustomerId: r.stripe_customer_id ? String(r.stripe_customer_id) : undefined,
  stripeSubscriptionId: r.stripe_subscription_id
    ? String(r.stripe_subscription_id)
    : undefined,
  currentPeriodEnd: r.current_period_end ? String(r.current_period_end) : undefined,
  cancelAtPeriodEnd: Boolean(Number(r.cancel_at_period_end)),
  paymentStatus: r.payment_status ? (String(r.payment_status) as Subscription["paymentStatus"]) : undefined,
  terms: r.terms_json ? (JSON.parse(String(r.terms_json)) as PlanTerms) : undefined,
});

export async function getSubscription(userId: string): Promise<Subscription | null> {
  const db = await getDb();
  const row = await db.get("SELECT * FROM subscriptions WHERE user_id = ?", userId);
  return row ? mapSubscription(row) : null;
}

/** The level an administrator gave this account. Missing when it follows the plan they pay for. */
export async function getGivenLevel(userId: string): Promise<ServiceLevel | undefined> {
  const db = await getDb();
  const row = await db.get("SELECT given_level FROM users WHERE id = ?", userId);
  return row?.given_level ? asLevel(Number(row.given_level)) : undefined;
}

export async function setGivenLevel(userId: string, level: ServiceLevel | null): Promise<void> {
  const db = await getDb();
  await db.run("UPDATE users SET given_level = ? WHERE id = ?", level, userId);
}

export async function findUserByStripeCustomer(customerId: string): Promise<string | null> {
  const db = await getDb();
  const row = await db.get(
    "SELECT user_id FROM subscriptions WHERE stripe_customer_id = ?",
    customerId
  );
  return row ? String(row.user_id) : null;
}

/**
 * Stores what Stripe last said. Stripe can deliver events late and out of
 * order, so anything older than what is stored is ignored.
 */
export async function saveSubscription(s: Subscription, eventAt: number): Promise<void> {
  const db = await getDb();
  await db.run(
    `INSERT INTO subscriptions (
       user_id, plan_id, status, stripe_customer_id, stripe_subscription_id,
       current_period_end, cancel_at_period_end, terms_json, last_event_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET
       plan_id = excluded.plan_id, status = excluded.status,
       stripe_customer_id = COALESCE(excluded.stripe_customer_id, subscriptions.stripe_customer_id),
       stripe_subscription_id = COALESCE(excluded.stripe_subscription_id, subscriptions.stripe_subscription_id),
       current_period_end = excluded.current_period_end,
       cancel_at_period_end = excluded.cancel_at_period_end, terms_json = excluded.terms_json,
       last_event_at = excluded.last_event_at, updated_at = excluded.updated_at
     WHERE excluded.last_event_at >= subscriptions.last_event_at`,
    s.userId,
    s.planId ?? null,
    s.status,
    s.stripeCustomerId ?? null,
    s.stripeSubscriptionId ?? null,
    s.currentPeriodEnd ?? null,
    s.cancelAtPeriodEnd ? 1 : 0,
    s.terms ? JSON.stringify(s.terms) : null,
    eventAt,
    new Date().toISOString()
  );
}

export async function listStripeSubscriptions(userId?: string): Promise<Subscription[]> {
  const db = await getDb();
  const rows = await db.all(
    `SELECT * FROM subscriptions WHERE stripe_subscription_id IS NOT NULL${userId ? " AND user_id = ?" : ""} ORDER BY user_id`,
    ...(userId ? [userId] : [])
  );
  return rows.map(mapSubscription);
}

/** How the latest payment went. Late news about an earlier one changes nothing. */
export async function savePaymentStatus(
  userId: string,
  status: NonNullable<Subscription["paymentStatus"]>,
  eventAt: number
): Promise<void> {
  const db = await getDb();
  await db.run(
    "UPDATE subscriptions SET payment_status = ?, payment_event_at = ? WHERE user_id = ? AND payment_event_at <= ?",
    status,
    eventAt,
    userId,
    eventAt
  );
}

/** Stripe sends the same event again until it hears that it worked. */
export async function wasBillingEventHandled(id: string): Promise<boolean> {
  const db = await getDb();
  return Boolean(await db.get("SELECT 1 FROM billing_events WHERE id = ?", id));
}

export async function recordBillingEvent(id: string, type: string): Promise<void> {
  const db = await getDb();
  await db.run(
    `INSERT INTO billing_events (id, event_type, created_at) VALUES (?, ?, ?)
     ON CONFLICT (id) DO NOTHING`,
    id,
    type,
    new Date().toISOString()
  );
}

/** False when this exact reminder was already sent. */
export async function claimReminder(
  dedupeKey: string,
  userId: string,
  matterId: string
): Promise<boolean> {
  const db = await getDb();
  const res = await db.run(
    `INSERT INTO reminder_log (dedupe_key, user_id, matter_id, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (dedupe_key) DO NOTHING`,
    dedupeKey,
    userId,
    matterId,
    new Date().toISOString()
  );
  return Number(res.changes) > 0;
}

export async function releaseReminder(dedupeKey: string): Promise<void> {
  const db = await getDb();
  await db.run("DELETE FROM reminder_log WHERE dedupe_key = ?", dedupeKey);
}
