import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  consumeAuthRateLimit,
  getCurrentUser,
  SESSION_COOKIE_NAME,
  updateUserProfileAndSettings,
} from "@/lib/auth/auth";
import { sanitizeUserPreferences } from "@/lib/auth/preferences";
import { UserFacingError } from "@/lib/errors";

/** undefined leaves the field alone; null clears it. */
function optionalText(value: unknown): string | null | undefined {
  return value === undefined || value === null ? value : String(value);
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  }
  return NextResponse.json({ user });
}

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  }

  try {
    const body = await req.json();
    // Slows password guessing from a session left open on a shared computer.
    if (body.currentPassword) {
      const rate = await consumeAuthRateLimit(req, "account", 20, 10 * 60 * 1000);
      if (!rate.allowed) {
        return NextResponse.json(
          { error: "Too many attempts. Please try again in a few minutes." },
          { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
        );
      }
    }
    const sessionToken = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
    const updated = await updateUserProfileAndSettings(user.id, {
      fullName: body.fullName !== undefined ? String(body.fullName) : undefined,
      email: body.email !== undefined ? String(body.email) : undefined,
      phone: optionalText(body.phone),
      address: optionalText(body.address),
      organization: optionalText(body.organization),
      avatarDataUrl: optionalText(body.avatarDataUrl),
      preferences:
        body.preferences && typeof body.preferences === "object"
          ? sanitizeUserPreferences(body.preferences)
          : undefined,
      currentPassword:
        body.currentPassword !== undefined ? String(body.currentPassword) : undefined,
      newPassword:
        body.newPassword !== undefined ? String(body.newPassword) : undefined,
    }, sessionToken);
    return NextResponse.json({ user: updated });
  } catch (err) {
    if (err instanceof UserFacingError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return NextResponse.json(
      { error: "Unable to update account settings." },
      { status: 500 }
    );
  }
}
