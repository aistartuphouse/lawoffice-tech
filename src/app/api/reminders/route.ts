import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireApiUser, requireRole } from "@/lib/auth/api-guard";
import { siteOrigin } from "@/lib/config/origin";
import { runReminders } from "@/lib/notify/reminders";

export const maxDuration = 300;

function isScheduler(req: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const hash = (s: string) => crypto.createHash("sha256").update(s).digest();
  return crypto.timingSafeEqual(
    hash(req.headers.get("authorization") ?? ""),
    hash(`Bearer ${secret}`)
  );
}

/** The scheduler sends what is due. An administrator only sees how many would go out. */
export async function GET(req: Request) {
  if (isScheduler(req)) return NextResponse.json(await runReminders(siteOrigin(req), true));
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const roleError = await requireRole(auth.user, ["admin"]);
  if (roleError) return roleError;
  return NextResponse.json(await runReminders(siteOrigin(req), false));
}
