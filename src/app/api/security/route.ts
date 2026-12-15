import { NextResponse } from "next/server";
import { requireApiUser, requireRole } from "@/lib/auth/api-guard";
import { listSecurityLogs } from "@/lib/domain/db";

export async function GET() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const roleError = await requireRole(auth.user, ["admin"]);
  if (roleError) return roleError;

  const logs = await listSecurityLogs(100);
  return NextResponse.json({ logs });
}
