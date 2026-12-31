import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth/api-guard";
import { getPlan, termsOf } from "@/lib/billing/plans";
import { billingStatus, createCheckout } from "@/lib/billing/stripe";
import { LIVE_STATUSES } from "@/lib/billing/sync";
import { siteOrigin } from "@/lib/config/origin";
import {
  getSubscription,
  insertServiceRequest,
  updateServiceRequest,
} from "@/lib/domain/account-services";
import { addAuditEvent, canUserAccessMatter, getMatter } from "@/lib/domain/db";
import { publicErrorMessage } from "@/lib/errors";

/** Records the choice of service, then hands over to Stripe to take payment. */
export async function POST(req: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const { user } = auth;
  if (user.role !== "client") {
    return NextResponse.json({ error: "Only clients can hire an attorney." }, { status: 403 });
  }
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const plan = getPlan(body.planId);
  if (!plan) return NextResponse.json({ error: "Choose a service." }, { status: 400 });
  if (body.confirmed !== true) {
    return NextResponse.json(
      { error: "Confirm that you agree to the price and terms." },
      { status: 400 }
    );
  }
  const matterId = typeof body.matterId === "string" && body.matterId ? body.matterId : undefined;
  if (matterId) {
    const matter = await getMatter(matterId);
    if (!matter || !(await canUserAccessMatter(user, matter))) {
      return NextResponse.json({ error: "Case not found." }, { status: 404 });
    }
  }
  const current = await getSubscription(user.id);
  if (current && LIVE_STATUSES.has(current.status)) {
    return NextResponse.json(
      { error: "You already have a plan. Change it in Account Settings, under Billing." },
      { status: 409 }
    );
  }

  const request = await insertServiceRequest({
    userId: user.id,
    matterId,
    planId: plan.id,
    priceCents: plan.priceCents,
    terms: termsOf(plan),
  });
  if (matterId) {
    await addAuditEvent(
      matterId,
      "client",
      "SERVICE_REQUESTED",
      `${user.fullName} asked for ${plan.name}.`
    );
  }
  if (!billingStatus().ready) {
    // The request still reaches the team. Nothing is charged.
    return NextResponse.json({ requested: true }, { status: 202 });
  }
  try {
    const session = await createCheckout({
      requestId: request.id,
      userId: user.id,
      email: user.email,
      customerId: current?.stripeCustomerId,
      planId: plan.id,
      origin: siteOrigin(req),
      returnPath: matterId ? `/portal?matter=${encodeURIComponent(matterId)}` : "/portal",
    });
    await updateServiceRequest(request.id, "checkout_started", session.id);
    return NextResponse.json({ url: session.url });
  } catch (err) {
    await updateServiceRequest(request.id, "cancelled");
    return NextResponse.json(
      {
        error: publicErrorMessage(
          err,
          "The payment page couldn't be opened. You have not been charged. Please try again.",
          "billing/checkout"
        ),
      },
      { status: 502 }
    );
  }
}
