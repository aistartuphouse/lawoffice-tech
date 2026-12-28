import { listDirectoryUsers } from "@/lib/domain/admin-users";
import { claimReminder, getAssistantState, releaseReminder } from "@/lib/domain/account-services";
import { listInbox } from "@/lib/domain/case-activity";
import { getMatterWorkspaceForUser } from "@/lib/domain/db";
import { buildGuidance } from "@/lib/assistant/guidance";
import { getUserById } from "@/lib/auth/auth";

/*
 * Reminder emails. Off unless REMINDERS_ENABLED=true and a mail service is set
 * up. The email never says what the question or the case is about.
 */

export const REMINDER_SUBJECT = "Steve has a question about your case.";

export function reminderText(origin: string): string {
  return [
    "Hello,",
    "",
    "Steve has something waiting for you in your case on LawOffice.tech. Sign in to read it and answer:",
    `${origin}/portal`,
    "",
    "For your privacy, this email leaves out the details. You can turn reminders off in Account Settings.",
  ].join("\n");
}

export function remindersReady(): boolean {
  return (
    process.env.REMINDERS_ENABLED === "true" &&
    Boolean(process.env.RESEND_API_KEY?.trim() && process.env.REMINDER_FROM_EMAIL?.trim())
  );
}

async function send(to: string, origin: string, idempotencyKey: string): Promise<void> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({
      from: process.env.REMINDER_FROM_EMAIL!.trim(),
      to: [to],
      subject: REMINDER_SUBJECT,
      text: reminderText(origin),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Mail service answered ${res.status}`);
}

export interface ReminderRun {
  sent: number;
  /** What would go out if sending were on. */
  due: number;
  failed: number;
  dryRun: boolean;
}

/** One email per person per situation, however often this runs. */
export async function runReminders(origin: string, wantsToSend: boolean): Promise<ReminderRun> {
  const dryRun = !wantsToSend || !remindersReady();
  const run: ReminderRun = { sent: 0, due: 0, failed: 0, dryRun };
  for (let page = 1; ; page++) {
    const { users, total } = await listDirectoryUsers({
      role: "client",
      status: "active",
      page,
      pageSize: 50,
    });
    for (const listed of users) {
      const user = await getUserById(listed.id);
      // People opt in; nobody is emailed by default.
      if (!user?.preferences?.steveEmailReminders) continue;
      for (const thread of await listInbox(user.id)) {
        const workspace = await getMatterWorkspaceForUser(thread.matterId, user);
        if (!workspace) continue;
        const { notices } = buildGuidance(workspace, {
          role: user.role,
          state: await getAssistantState(user.id, thread.matterId),
        });
        const notice = notices.find((n) => n.level !== "standard");
        if (!notice) continue;
        run.due++;
        if (dryRun) continue;
        const key = `${user.id}:${thread.matterId}:${notice.key}:${notice.signature}`;
        if (!(await claimReminder(key, user.id, thread.matterId))) continue;
        try {
          await send(user.email, origin, key);
          run.sent++;
        } catch (err) {
          run.failed++;
          await releaseReminder(key);
          console.error("[reminders]", err);
        }
      }
    }
    if (page * 50 >= total) break;
  }
  return run;
}
