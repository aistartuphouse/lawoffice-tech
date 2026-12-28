import { NextResponse } from "next/server";
import { sessionCookieOptions } from "@/lib/auth/auth";
import { CHOICE_COOKIE, CHOICE_DAYS, LAST_SIGN_IN_COOKIE } from "@/lib/cookie-choice";

/**
 * Saves the choice from the cookie notice. It is set here because some browsers
 * drop a cookie that a page sets for itself after a week.
 */
export async function POST(req: Request) {
  const { choice } = (await req.json().catch(() => ({}))) as { choice?: unknown };
  if (choice !== "all" && choice !== "needed") {
    return NextResponse.json({ error: "Choose accept or decline." }, { status: 400 });
  }
  const res = NextResponse.json({ choice });
  res.cookies.set(CHOICE_COOKIE, choice, {
    ...sessionCookieOptions(req, new Date(Date.now() + CHOICE_DAYS * 86_400_000)),
    // The notice reads it in the browser. It holds nothing private.
    httpOnly: false,
  });
  if (choice === "needed") {
    res.cookies.set(LAST_SIGN_IN_COOKIE, "", sessionCookieOptions(req, new Date(0)));
  }
  return res;
}
