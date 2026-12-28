import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  getCurrentUser,
  revokeOtherUserSessions,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/auth";

export async function POST() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  }

  try {
    const sessionToken = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
    const revokedCount = await revokeOtherUserSessions(user.id, sessionToken);
    return NextResponse.json({ revokedCount });
  } catch (err) {
    console.error("[auth] Failed to revoke other sessions:", err);
    return NextResponse.json(
      { error: "Unable to sign out other sessions." },
      { status: 500 }
    );
  }
}
