import crypto from "node:crypto";
import { getDb } from "@/lib/domain/db";

/*
 * The one place that sends email. Every attempt is kept in outbound_mail with
 * what really happened, so nobody is told a message went out when it didn't.
 */

export interface Mail {
  /** Why it is sent, such as "support" or "team". */
  purpose: string;
  to: string;
  subject: string;
  text: string;
  replyTo?: string;
  matterId?: string;
  userId?: string;
  /** The same key never sends twice. */
  key?: string;
}

/** "sent" means the mail service accepted it. Nobody can promise it was read. */
export type MailResult =
  | { status: "sent" }
  | { status: "off" }
  | { status: "failed"; error: string };

type Transport = (mail: Mail & { from: string; key: string }) => Promise<void>;

async function resend(mail: Mail & { from: string; key: string }): Promise<void> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
      "Content-Type": "application/json",
      "Idempotency-Key": mail.key,
    },
    body: JSON.stringify({
      from: mail.from,
      to: [mail.to],
      reply_to: mail.replyTo,
      subject: mail.subject,
      text: mail.text,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Mail service answered ${res.status}`);
}

let testTransport: Transport | null = null;
/** Tests hand in a stand-in, so no test can reach a real inbox. */
export function setMailTransport(transport: Transport | null) {
  testTransport = transport;
}

const sender = () => process.env.MAIL_FROM?.trim() || process.env.REMINDER_FROM_EMAIL?.trim() || "";

/** Off until someone turns it on and a mail service is set up. */
export function mailReady(purpose?: string): boolean {
  // Reminders have a switch of their own.
  const on = (purpose === "reminder" ? process.env.REMINDERS_ENABLED : process.env.OUTBOUND_MAIL_ENABLED) === "true";
  return on && Boolean(testTransport || (process.env.RESEND_API_KEY?.trim() && sender()));
}

/** Header fields are one line: a line break in one could add another. */
const oneLine = (value: string) => value.replace(/[\r\n]+/g, " ").trim();

export async function sendMail(mail: Mail): Promise<MailResult> {
  const id = crypto.randomUUID();
  let result: MailResult;
  if (!mailReady(mail.purpose)) result = { status: "off" };
  else {
    try {
      const message = {
        ...mail,
        to: oneLine(mail.to),
        subject: oneLine(mail.subject).slice(0, 200),
        replyTo: mail.replyTo && oneLine(mail.replyTo),
        from: sender() || "test@lawoffice.test",
        key: mail.key ?? id,
      };
      await (testTransport ?? resend)(message);
      result = { status: "sent" };
    } catch (err) {
      console.error(`[mail] ${mail.purpose}:`, err instanceof Error ? err.message : "failed");
      result = { status: "failed", error: err instanceof Error ? err.message.slice(0, 200) : "Unknown" };
    }
  }
  const db = await getDb();
  await db.run(
    `INSERT INTO outbound_mail (id, purpose, matter_id, user_id, recipient, subject, status, error, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    mail.purpose,
    mail.matterId ?? null,
    mail.userId ?? null,
    oneLine(mail.to),
    oneLine(mail.subject).slice(0, 200),
    result.status,
    result.status === "failed" ? result.error : null,
    new Date().toISOString()
  );
  return result;
}
