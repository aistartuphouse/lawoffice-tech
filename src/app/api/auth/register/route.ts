import { NextResponse } from "next/server";
import {
  consumeAuthRateLimit,
  rememberSignIn,
  createSession,
  createUserAccount,
  getClientIp,
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
} from "@/lib/auth/auth";
import { logSecurityEvent } from "@/lib/domain/db";
import { publicErrorMessage, UserFacingError } from "@/lib/errors";

export async function POST(req: Request) {
  try {
    const rate = await consumeAuthRateLimit(req, "register", 10, 15 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many registration attempts. Please try again later." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSec) },
        }
      );
    }

    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
    }

    const email = String(body.email || "");
    const fullName = String(body.fullName || "");
    const password = String(body.password || "");
    const organization = body.organization ? String(body.organization) : undefined;

    if (
      body.role !== undefined &&
      body.role !== null &&
      String(body.role).trim() !== "" &&
      String(body.role).trim().toLowerCase() !== "client"
    ) {
      await logSecurityEvent({
        eventType: "ROLE_ESCALATION_BLOCKED",
        detail: `Blocked self-registration attempt with privileged role "${String(body.role)}" from IP ${getClientIp(req)} (${email.trim().toLowerCase()}).`,
      });
      return NextResponse.json(
        {
          error:
            "Attorney and staff accounts cannot be self-registered. Please contact an administrator.",
        },
        { status: 403 }
      );
    }

    // Public registration is strictly client-only.
    const user = await createUserAccount({
      email,
      fullName,
      password,
      role: "client",
      organization,
    });

    const { token, expiresAt } = await createSession(
      user.id,
      req.headers.get("user-agent") || undefined
    );

    const res = NextResponse.json({ user, expiresAt }, { status: 201 });
    res.cookies.set(
      SESSION_COOKIE_NAME,
      token,
      sessionCookieOptions(req, new Date(expiresAt))
    );
    rememberSignIn(req, res, "email");
    return res;
  } catch (err) {
    if (err instanceof UserFacingError) {
      const status = err.message.includes("already exists") ? 409 : 400;
      return NextResponse.json({ error: err.message }, { status });
    }
    return NextResponse.json(
      {
        error: publicErrorMessage(
          err,
          "Registration failed. Please try again.",
          "auth/register"
        ),
      },
      { status: 500 }
    );
  }
}
