import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  getCurrentUser,
  SESSION_COOKIE_NAME,
  updateUserProfileAndSettings,
} from "@/lib/auth/auth";
import { UserFacingError } from "@/lib/errors";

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
    const sessionToken = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
    const updated = await updateUserProfileAndSettings(user.id, {
      fullName: body.fullName !== undefined ? String(body.fullName) : undefined,
      organization:
        body.organization !== undefined
          ? body.organization === null
            ? null
            : String(body.organization)
          : undefined,
      avatarDataUrl:
        body.avatarDataUrl !== undefined
          ? body.avatarDataUrl === null
            ? null
            : String(body.avatarDataUrl)
          : undefined,
      preferences:
        body.preferences && typeof body.preferences === "object"
          ? {
              defaultShowTextLayer:
                typeof body.preferences.defaultShowTextLayer === "boolean"
                  ? body.preferences.defaultShowTextLayer
                  : undefined,
              compactMode:
                typeof body.preferences.compactMode === "boolean"
                  ? body.preferences.compactMode
                  : undefined,
            }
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
