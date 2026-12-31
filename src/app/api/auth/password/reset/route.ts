import { NextResponse } from "next/server";
import { consumeAuthRateLimit } from "@/lib/auth/auth";
import { resetPassword } from "@/lib/auth/password-reset";
import { publicErrorMessage, UserFacingError } from "@/lib/errors";

/** Sets a new password with the token from an emailed link. */
export async function POST(req: Request) {
  try {
    const rate = await consumeAuthRateLimit(req, "recovery", 10, 15 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many attempts. Please try again in a few minutes." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
      );
    }
    const body = (await req.json().catch(() => ({}))) as { token?: unknown; password?: unknown };
    await resetPassword(
      typeof body.token === "string" ? body.token : "",
      typeof body.password === "string" ? body.password : ""
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: publicErrorMessage(err, "Your password wasn't changed. Please try again.", "auth/password") },
      { status: err instanceof UserFacingError ? 400 : 500 }
    );
  }
}
