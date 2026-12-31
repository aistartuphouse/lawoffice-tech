import { NextResponse } from "next/server";
import { logAdminCrossAccess, requireMatterAccess } from "@/lib/auth/api-guard";
import { siteOrigin } from "@/lib/config/origin";
import { insertCaseMessage, openWorkItem } from "@/lib/domain/case-activity";
import { addAuditEvent, getMatterWorkspaceForUser, listCaseTeam } from "@/lib/domain/db";
import { publicErrorMessage } from "@/lib/errors";
import { sendMail } from "@/lib/notify/mail";

const MAX = 2000;
const list = (names: string[]) => new Intl.ListFormat("en").format(names);

/**
 * Something for the people on the case: a message, a red flag, or a request for
 * an attorney to look. The answer says what was saved and what was emailed.
 */
export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  const { user, matter } = guard;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const text = typeof body.text === "string" ? body.text.trim() : "";
  const kind = (["email_team", "red_flag", "referral"] as const).find((k) => k === body.kind);
  if (!kind || !text) return NextResponse.json({ error: "Write what you want to say first." }, { status: 400 });
  if (text.length > MAX) {
    return NextResponse.json({ error: `Keep it under ${MAX.toLocaleString("en-US")} characters.` }, { status: 400 });
  }
  try {
    const byClient = user.role === "client";
    const team = (await listCaseTeam(id)).filter((p) => p.id !== user.id);
    const attorneys = team.filter((p) => p.role === "attorney");
    const saved: string[] = [];

    if (kind === "email_team" && byClient) {
      await insertCaseMessage(id, user, text, []);
      saved.push("Your message is saved in Messages.");
    } else {
      // Counsel's notes to each other stay out of Messages, which the client reads.
      const item = await openWorkItem({
        matterId: id,
        kind: kind === "red_flag" ? "red_flag" : "attorney_review",
        title:
          kind === "red_flag"
            ? `Red flag from ${user.fullName}: ${text.slice(0, 120)}`
            : kind === "referral"
              ? `${user.fullName} asked for an attorney to look at this case`
              : `Note from ${user.fullName}: ${text.slice(0, 120)}`,
        detail: text,
        status: "awaiting_attorney",
        createdByUserId: user.id,
      });
      saved.push(
        item.isNew
          ? kind === "red_flag"
            ? "The red flag is on the case for an attorney to check."
            : "Your request is on the case for an attorney."
          : "This was already on the case, so it wasn't added twice."
      );
      if (!item.isNew) return NextResponse.json({ message: saved[0], delivery: "already_open" });
    }
    await addAuditEvent(
      id,
      byClient ? "client" : "attorney",
      kind === "red_flag" ? "RED_FLAG_RAISED" : kind === "referral" ? "ATTORNEY_REFERRAL_REQUESTED" : "TEAM_EMAIL_REQUESTED",
      `${user.fullName}${body.viaSteve === true ? ", through Steve," : ""} ${
        kind === "red_flag" ? "raised a red flag" : kind === "referral" ? "asked for an attorney" : "wrote to the case team"
      }.`
    );

    const to = kind === "referral" ? attorneys : team;
    let delivery: "sent" | "partly_sent" | "off" | "failed" | "nobody" = "nobody";
    if (to.length === 0) {
      saved.push(
        byClient
          ? "No attorney is on this case yet, so nobody will see it until one joins."
          : "Nobody else from the firm is on this case, so no email was sent."
      );
    } else {
      // Email is not private enough for case details, so it only says where to look.
      const results = await Promise.all(
        to.map((p) =>
          sendMail({
            purpose: kind,
            to: p.email,
            subject: "Something new is waiting on one of your cases",
            text: `Hello ${p.fullName},\n\n${
              kind === "red_flag" ? "A red flag was raised" : kind === "referral" ? "Someone asked for an attorney" : "There is a new message"
            } on one of your cases. Sign in to read it:\n${siteOrigin(req)}/portal?matter=${id}\n\nFor privacy, this email leaves out the details.`,
            matterId: id,
            userId: user.id,
          })
        )
      );
      const reached = to.filter((_, i) => results[i].status === "sent").map((p) => p.fullName);
      const missed = to.filter((_, i) => results[i].status === "failed").map((p) => p.fullName);
      delivery = reached.length === to.length ? "sent" : reached.length ? "partly_sent" : missed.length ? "failed" : "off";
      if (reached.length) saved.push(`An email telling them to look went out to ${list(reached)}.`);
      if (missed.length) saved.push(`The email to ${list(missed)} failed. They will see it when they sign in.`);
      if (delivery === "off") saved.push(`Email isn't turned on here, so none was sent. ${list(to.map((p) => p.fullName))} will see it when they sign in.`);
    }
    await logAdminCrossAccess({
      user,
      matter,
      eventType: "ADMIN_MATTER_MODIFIED",
      detail: `Wrote to the team on "${matter.title}".`,
    });
    return NextResponse.json({
      message: saved.join(" "),
      delivery,
      workspace: await getMatterWorkspaceForUser(id, user),
    });
  } catch (err) {
    return NextResponse.json(
      { error: publicErrorMessage(err, "That wasn't sent. Please try again.", "matters/team") },
      { status: 500 }
    );
  }
}
