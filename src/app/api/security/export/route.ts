import { requireApiUser, requireRole } from "@/lib/auth/api-guard";
import { listSecurityLogs, logSecurityEvent } from "@/lib/domain/db";
import { toCsv } from "@/lib/text/csv";
import { words } from "@/lib/text/words";

/** Every entry in the security log, as a file for a spreadsheet. Exporting it is recorded too. */
export async function GET() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const roleError = await requireRole(auth.user, ["admin"]);
  if (roleError) return roleError;

  const logs = await listSecurityLogs(null);
  await logSecurityEvent({
    userId: auth.user.id,
    eventType: "SECURITY_LOG_EXPORTED",
    detail: `Admin ${auth.user.email} exported ${logs.length} security log entries.`,
  });
  const csv = toCsv([
    ["Time (UTC)", "Action", "Result", "Details", "By", "User", "Case", "Before", "After"],
    ...logs.map((l) => [
      l.createdAt,
      words(l.eventType),
      l.result ?? "success",
      l.detail,
      l.actorEmail,
      l.targetEmail,
      l.matterTitle,
      l.previousValue,
      l.newValue,
    ]),
  ]);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="security-log-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
