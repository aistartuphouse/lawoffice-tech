import { NextResponse } from "next/server";
import { requireApiUser, requireRole } from "@/lib/auth/api-guard";
import { billingStatus } from "@/lib/billing/stripe";
import { LIKELIHOOD_METHOD, validatedMethod } from "@/lib/domain/likelihood";
import { getAiConfig } from "@/lib/domain/runtime-config";
import { mailReady } from "@/lib/notify/mail";

export interface ConnectionStatus {
  name: string;
  ready: boolean;
  /** Plain words, never a key or an account number. */
  detail: string;
}

/** What is set up on this server. It reads settings only: "set up" isn't proof that the other side answers. */
export async function GET() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const roleError = await requireRole(auth.user, ["admin"]);
  if (roleError) return roleError;

  const ai = getAiConfig();
  const billing = billingStatus();
  const test = billing.ready && /^(sk|rk)_test_/.test(billing.key);
  const signed = Boolean(process.env.STRIPE_WEBHOOK_SECRET?.trim());
  const mail = mailReady("support");
  const scored = validatedMethod() === LIKELIHOOD_METHOD;
  const connections: ConnectionStatus[] = [
    {
      name: ai.ready && ai.provider === "gemini" ? "Gemini (testing)" : "Claude",
      ready: ai.ready,
      detail: ai.ready ? `Set up with ${ai.model}.${ai.provider === "gemini" ? " Use made-up files only." : ""}` : `${ai.message} Steve answers from built-in rules, and new files wait to be read.`,
    },
    {
      name: "Stripe",
      ready: billing.ready && signed,
      detail: !billing.ready
        ? billing.reason === "live_blocked"
          ? "A live key is set, but live charges are switched off."
          : "Not set up. Choosing a plan sends a request and charges nothing."
        : !signed
          ? "STRIPE_WEBHOOK_SECRET is not set, so paid plans won't turn on."
          : test
            ? "Set up in test mode. No real money moves."
            : "Set up with a live key. Charges are real.",
    },
    {
      name: "Email",
      ready: mail,
      detail: mail ? "Set up." : "Off. Messages are saved here, and nothing is sent.",
    },
    {
      name: "Likelihood of success",
      ready: ai.ready,
      detail: `${ai.ready ? "Clients see Steve's estimate, which hasn't been tested against past results." : "Steve can't estimate without AI."}${scored ? " An attorney's reviewed assessment replaces it." : ""}`,
    },
  ];
  return NextResponse.json({ connections }, { headers: { "Cache-Control": "private, no-store" } });
}
