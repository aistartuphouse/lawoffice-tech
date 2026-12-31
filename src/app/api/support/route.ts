import { NextResponse } from "next/server";
import { consumeAuthRateLimit, getCurrentUser } from "@/lib/auth/auth";
import { getSiteContact } from "@/lib/config/site";
import { insertSupportRequest, setSupportDelivery } from "@/lib/domain/account-services";
import { publicErrorMessage } from "@/lib/errors";
import { sendMail } from "@/lib/notify/mail";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** What the Contact form fills in for someone signed in. Never cached or shared. */
export async function GET() {
  const user = await getCurrentUser();
  return NextResponse.json(
    { person: user && { name: user.fullName, email: user.email } },
    { headers: { "Cache-Control": "no-store" } }
  );
}

/** The Contact form. Saved for the Support page first, then emailed. */
export async function POST(req: Request) {
  const rate = await consumeAuthRateLimit(req, "support", 6, 15 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "You've sent several messages already. Please try again in a few minutes." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }
  try {
    const user = await getCurrentUser();
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const read = (key: string, max: number) =>
      typeof body[key] === "string" ? (body[key] as string).trim().slice(0, max) : "";
    const name = user?.fullName || read("name", 160);
    const email = user?.email || read("email", 254);
    const message = read("message", 5000);
    if (!name || !EMAIL.test(email) || !message) {
      return NextResponse.json(
        { error: "Add your name, a valid email address and a message." },
        { status: 400 }
      );
    }
    const topic = read("topic", 80) || "General question";
    const id = await insertSupportRequest({
      userId: user?.id,
      name,
      email,
      topic,
      message,
    });
    const delivery = await sendMail({
      purpose: "support",
      to: getSiteContact().email,
      replyTo: email,
      subject: `LawOffice.tech contact: ${topic}`,
      text: [
        `Name: ${name}`,
        `Email: ${email}`,
        user ? `Account: signed in as ${user.role}` : "Account: guest, so the name and email are as typed",
        `Topic: ${topic}`,
        "",
        message,
      ].join("\n"),
      userId: user?.id,
      key: `support-${id}`,
    });
    await setSupportDelivery(id, delivery.status, delivery.status === "failed" ? delivery.error : undefined);
    return NextResponse.json({ ok: true, delivery: delivery.status }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: publicErrorMessage(err, "Your message wasn't sent. Please try again.", "support") },
      { status: 500 }
    );
  }
}
