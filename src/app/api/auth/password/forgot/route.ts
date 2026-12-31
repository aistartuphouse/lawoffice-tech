import { after, NextResponse } from "next/server";
import { consumeAuthRateLimit, isEmail, normalizeEmail } from "@/lib/auth/auth";
import { canSendReset, resetOrigin, sendPasswordReset } from "@/lib/auth/password-reset";
import { publicErrorMessage } from "@/lib/errors";

/** Asks for a reset link. The answer is the same whether or not the email has an account. */
export async function POST(req: Request) {
  try {
    const rate = await consumeAuthRateLimit(req, "recovery", 10, 15 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many attempts. Please try again in a few minutes." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
      );
    }
    const body = (await req.json().catch(() => ({}))) as { email?: unknown };
    const email = normalizeEmail(typeof body.email === "string" ? body.email : "");
    if (!isEmail(email)) {
      return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    }
    const origin = resetOrigin(req);
    if (!origin || !canSendReset(req)) return NextResponse.json({ delivery: "off" });
    // Done after answering, so how long it takes gives nothing away either.
    after(() =>
      sendPasswordReset(email, origin).catch((err) =>
        console.error("[auth/password]", err instanceof Error ? err.message : "failed")
      )
    );
    return NextResponse.json({ delivery: "on" });
  } catch (err) {
    return NextResponse.json(
      { error: publicErrorMessage(err, "That didn't work. Please try again.", "auth/password") },
      { status: 500 }
    );
  }
}
