import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  getUserFromSessionToken,
  revokeSessionToken,
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
} from "@/lib/auth/auth";
import { logSecurityEvent } from "@/lib/domain/db";

export async function POST(req: Request) {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (token) {
    const user = await getUserFromSessionToken(token);
    await revokeSessionToken(token);
    if (user) {
      await logSecurityEvent({
        userId: user.id,
        eventType: "LOGOUT",
        detail: `Signed out (${user.email}).`,
      });
    }
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE_NAME, "", sessionCookieOptions(req, new Date(0)));
  return res;
}
