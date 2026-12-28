import { NextResponse } from "next/server";
import {
  authenticateCredentials,
  consumeAuthRateLimit,
  rememberSignIn,
  createSession,
  ensureEnvAdminBootstrapped,
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
} from "@/lib/auth/auth";
import { publicErrorMessage } from "@/lib/errors";

export async function POST(req: Request) {
  try {
    const rate = await consumeAuthRateLimit(req, "login", 25, 10 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many sign-in attempts from this network. Please try again later." },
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
    const password = String(body.password || "");

    if (!email.trim() || !password) {
      return NextResponse.json(
        { error: "Email and password are required." },
        { status: 400 }
      );
    }

    await ensureEnvAdminBootstrapped();

    const result = await authenticateCredentials(email, password);
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }

    const { token, expiresAt } = await createSession(
      result.user.id,
      req.headers.get("user-agent") || undefined
    );

    const res = NextResponse.json({
      user: result.user,
      expiresAt,
    });
    res.cookies.set(
      SESSION_COOKIE_NAME,
      token,
      sessionCookieOptions(req, new Date(expiresAt))
    );
    rememberSignIn(req, res, "email");
    return res;
  } catch (err) {
    return NextResponse.json(
      {
        error: publicErrorMessage(err, "Sign-in failed. Please try again.", "auth/login"),
      },
      { status: 500 }
    );
  }
}
