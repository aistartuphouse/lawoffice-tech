import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LEGACY_PLANS, PLANS, SELF_HELP, planAccess, termsOf } from "@/lib/billing/plans";
import { planOf } from "@/lib/billing/stripe";
import { getGivenLevel, getSubscription, setGivenLevel, listServiceRequests, listSupportRequests, saveSubscription } from "@/lib/domain/account-services";
import type { UserAccount } from "@/lib/domain/types";
import { startCase, type TestCase } from "../helpers/server-case";

let me: UserAccount | null = null;
vi.mock("@/lib/auth/auth", async () => ({
  ...(await vi.importActual<typeof import("@/lib/auth/auth")>("@/lib/auth/auth")),
  getCurrentUser: async () => me,
}));

import { POST as checkout } from "@/app/api/billing/checkout/route";
import { POST as reconcile } from "@/app/api/billing/reconcile/route";
import { GET as account } from "@/app/api/billing/route";
import { POST as webhook } from "@/app/api/billing/webhook/route";
import { GET as whoAmI, POST as contact } from "@/app/api/support/route";

let t: TestCase;
/** What the pretend Stripe holds, and what it was asked. */
let stripe: { subs: Record<string, object>; calls: Array<{ url: string; body: string }>; down: boolean };

beforeEach(async () => {
  t = await startCase();
  Object.assign(process.env, { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_test" });
  stripe = { subs: {}, calls: [], down: false };
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    expect(url).toMatch(/^https:\/\/api\.stripe\.com\//);
    stripe.calls.push({ url, body: String(init?.body ?? "") });
    if (stripe.down) return new Response("{}", { status: 503 });
    const id = /subscriptions\/([^?]+)/.exec(url)?.[1];
    if (id) return Response.json(stripe.subs[id] ?? {}, { status: stripe.subs[id] ? 200 : 404 });
    return Response.json({ id: "cs_1", url: "https://checkout.stripe.com/c/pay/cs_1", customer: "cus_1" });
  });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  me = null;
  await t.stop();
});

const sub = (over: object = {}) => ({
  id: "sub_1", customer: "cus_1", status: "active", cancel_at_period_end: false,
  metadata: { user_id: t.client.id, plan_id: "guided" },
  items: { data: [{ price: { unit_amount: 29_500 }, current_period_end: 1_900_000_000 }] },
  ...over,
});
let n = 0;
const event = async (type: string, object: object, over: { id?: string; created?: number; secret?: string; livemode?: boolean } = {}) => {
  const created = over.created ?? 1000 + ++n;
  const payload = JSON.stringify({ id: over.id ?? `evt_${n}_${type}`, type, created, livemode: over.livemode, data: { object } });
  const at = Math.floor(Date.now() / 1000);
  const v1 = crypto.createHmac("sha256", over.secret ?? "whsec_test").update(`${at}.${payload}`).digest("hex");
  return webhook(t.send("POST", payload, { "stripe-signature": `t=${at},v1=${v1}` }));
};

describe("the four levels", () => {
  it("are named and priced as agreed, and only two of them put an attorney to work", () => {
    expect(SELF_HELP.level).toBe(1);
    expect(PLANS.map((p) => [p.level, p.name, p.priceCents, p.attorney])).toEqual([
      [2, "Guided Support", 29_500, false],
      [3, "Attorney Assistance", 39_500, true],
      [4, "Full Representation", 49_500, true],
    ]);
    // An old id never means a new plan.
    expect(PLANS.map((p) => p.id).filter((id) => LEGACY_PLANS.some((l) => l.id === (id as string)))).toEqual([]);
  });

  it("keep what an earlier subscriber agreed to", async () => {
    await saveSubscription({ userId: t.client.id, planId: "assistance", status: "active", cancelAtPeriodEnd: false }, 5);
    me = t.client;
    const data = (await (await account()).json()) as { subscription: { terms: { name: string; included: string[] } } };
    expect(data.subscription.terms).toMatchObject({ name: "Attorney Assistance", priceCents: 29_500 });
    expect(data.subscription.terms.included).toContain("Attorney review of your case and documents");
    expect(planOf({ id: "s", customer: "c", status: "active", metadata: { plan_id: "assistance" }, items: { data: [{ price: { unit_amount: 29_500 } }] } })).toBe("assistance");
  });

  it("give access while a payment is retried and stop when the plan ends", () => {
    const at = (status: string) => planAccess({ planId: "guided", status });
    expect(at("active")).toMatchObject({ active: true, grace: false });
    expect(at("past_due")).toMatchObject({ active: true, grace: true });
    for (const s of ["unpaid", "canceled", "incomplete", "incomplete_expired"]) expect(at(s).active).toBe(false);
    expect(planAccess(null).active).toBe(false);
  });
});

describe("checkout", () => {
  it("takes the price from the server, whatever the browser sends", async () => {
    me = t.client;
    const buy = (body: object) => checkout(t.send("POST", { planId: "full_representation", confirmed: true, priceCents: 1, amount: 1, ...body }));
    expect((await buy({})).status).toBe(200);
    const sent = decodeURIComponent(stripe.calls.find((c) => c.url.includes("checkout/sessions"))!.body);
    expect(sent).toContain("unit_amount]=49500");
    // Asking twice is one request.
    await buy({});
    expect(await listServiceRequests(t.client.id)).toMatchObject([{ priceCents: 49_500, terms: termsOf(PLANS[2]) }]);
    for (const planId of ["premier", "assistance", "nothing"]) expect((await buy({ planId })).status).toBe(400);
    me = null;
    expect((await buy({})).status).toBe(401);
  });
});

describe("news from Stripe", () => {
  it("must be signed, and live news is ignored while only tests are allowed", async () => {
    expect((await event("customer.subscription.updated", sub(), { secret: "wrong" })).status).toBe(400);
    stripe.subs.sub_1 = sub();
    expect(await (await event("customer.subscription.updated", sub(), { livemode: true })).json()).toMatchObject({ ignored: "live" });
    expect(await getSubscription(t.client.id)).toBeNull();
  });

  it("is retried after a failure and counted once", async () => {
    stripe.subs.sub_1 = sub();
    stripe.down = true;
    expect((await event("customer.subscription.created", sub(), { id: "evt_a", created: 10 })).status).toBe(500);
    stripe.down = false;
    expect((await event("customer.subscription.created", sub(), { id: "evt_a", created: 10 })).status).toBe(200);
    expect(await getSubscription(t.client.id)).toMatchObject({ planId: "guided", status: "active" });
    const calls = stripe.calls.length;
    expect((await event("customer.subscription.created", sub(), { id: "evt_a", created: 10 })).status).toBe(200);
    expect(stripe.calls).toHaveLength(calls);
  });

  it("follows a failed payment, its recovery, a change of plan and a cancellation", async () => {
    stripe.subs.sub_1 = sub();
    await event("customer.subscription.created", sub());
    stripe.subs.sub_1 = sub({ status: "past_due" });
    await event("invoice.payment_failed", { customer: "cus_1", parent: { subscription_details: { subscription: "sub_1" } } });
    const failed = await getSubscription(t.client.id);
    expect(failed).toMatchObject({ status: "past_due", paymentStatus: "failed" });
    expect(planAccess(failed)).toMatchObject({ active: true, grace: true });

    stripe.subs.sub_1 = sub();
    await event("invoice.paid", { customer: "cus_1", subscription: "sub_1" });
    expect(await getSubscription(t.client.id)).toMatchObject({ status: "active", paymentStatus: "paid" });

    stripe.subs.sub_1 = sub({ items: { data: [{ price: { unit_amount: 39_500 }, current_period_end: 1_900_000_000 }] }, cancel_at_period_end: true });
    await event("customer.subscription.updated", sub());
    expect(await getSubscription(t.client.id)).toMatchObject({
      planId: "attorney_assistance", cancelAtPeriodEnd: true, terms: { name: "Attorney Assistance", priceCents: 39_500 },
    });

    await event("customer.subscription.deleted", sub({ status: "canceled" }));
    expect(planAccess(await getSubscription(t.client.id)).active).toBe(false);
  });

  it("replaces a level an administrator gave only when another plan is bought", async () => {
    await setGivenLevel(t.client.id, 4);
    me = t.client;
    expect(await (await account()).json()).toMatchObject({ given: { level: 4, name: "Full Representation" } });
    stripe.subs.sub_1 = sub();
    await event("customer.subscription.created", sub());
    expect(await getGivenLevel(t.client.id)).toBeUndefined();
    await setGivenLevel(t.client.id, 3);
    await event("customer.subscription.updated", sub());
    expect(await getGivenLevel(t.client.id)).toBe(3);
  });

  it("about an old plan never ends the one being paid for", async () => {
    stripe.subs.sub_2 = sub({ id: "sub_2" });
    await event("customer.subscription.created", sub({ id: "sub_2" }));
    await event("customer.subscription.deleted", sub({ status: "canceled" }));
    expect(await getSubscription(t.client.id)).toMatchObject({ status: "active", stripeSubscriptionId: "sub_2" });
  });
});

describe("checking plans against Stripe", () => {
  it("repairs what was missed, and only administrators check everyone", async () => {
    stripe.subs.sub_1 = sub();
    await event("customer.subscription.created", sub());
    stripe.subs.sub_1 = sub({ status: "canceled" });
    me = t.otherClient;
    expect(await (await reconcile()).json()).toEqual({ checked: 0, changed: 0, failed: 0 });
    me = t.admin;
    expect(await (await reconcile()).json()).toEqual({ checked: 1, changed: 1, failed: 0 });
    expect(await getSubscription(t.client.id)).toMatchObject({ status: "canceled" });
  });
});

describe("the contact form", () => {
  const post = (body: object) => contact(t.send("POST", { topic: "Billing", message: "Please call me about my plan.", ...body }));

  it("fills in who is signed in, and nobody else", async () => {
    expect(await (await whoAmI()).json()).toEqual({ person: null });
    me = t.client;
    expect(await (await whoAmI()).json()).toEqual({ person: { name: "Dana Lin", email: "dana@example.com" } });
  });

  it("emails support with the account's own name and address", async () => {
    t.mail();
    me = t.client;
    const res = await post({ name: "Someone Else", email: "someone@else.example" });
    expect(await res.json()).toMatchObject({ delivery: "sent" });
    expect(t.outbox).toMatchObject([{ to: "admin@lawoffice.tech", replyTo: "dana@example.com" }]);
    expect(t.outbox[0].text).toContain("Name: Dana Lin");
    expect(t.outbox[0].text).not.toContain("someone@else.example");
  });

  it("works for guests, and can't be used to add email headers", async () => {
    t.mail();
    const res = await post({ name: "Gus Guest", email: "gus@example.com", topic: "Hi\r\nBcc: x@example.com" });
    expect(res.status).toBe(201);
    expect(t.outbox[0]).toMatchObject({ replyTo: "gus@example.com" });
    expect(t.outbox[0].subject).not.toMatch(/[\r\n]/);
    expect((await post({ name: "Gus", email: "not an email" })).status).toBe(400);
  });

  it("keeps the message and says so when the email doesn't go out", async () => {
    me = t.client;
    expect(await (await post({})).json()).toMatchObject({ delivery: "off" });
    t.mail(() => true);
    expect(await (await post({})).json()).toMatchObject({ delivery: "failed" });
    expect((await listSupportRequests()).map((r) => r.delivery).sort()).toEqual(["failed", "off"]);
  });
});
