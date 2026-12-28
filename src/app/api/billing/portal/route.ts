import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth/api-guard";
import { createPortal } from "@/lib/billing/stripe";
import { siteOrigin } from "@/lib/config/origin";
import { getSubscription } from "@/lib/domain/account-services";
import { publicErrorMessage } from "@/lib/errors";

export async function POST(req: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const subscription = await getSubscription(auth.user.id);
  if (!subscription?.stripeCustomerId) {
    return NextResponse.json({ error: "There is no plan to manage yet." }, { status: 404 });
  }
  try {
    const { url } = await createPortal(
      subscription.stripeCustomerId,
      `${siteOrigin(req)}/portal?settings=1`
    );
    return NextResponse.json({ url });
  } catch (err) {
    return NextResponse.json(
      {
        error: publicErrorMessage(
          err,
          "Billing couldn't be opened. Please try again.",
          "billing/portal"
        ),
      },
      { status: 502 }
    );
  }
}
