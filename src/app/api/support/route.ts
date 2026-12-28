import { NextResponse } from "next/server";
import { consumeAuthRateLimit, getCurrentUser } from "@/lib/auth/auth";
import { insertSupportRequest } from "@/lib/domain/account-services";
import { publicErrorMessage } from "@/lib/errors";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The Contact form. Requests wait in the admin Support page. */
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
    await insertSupportRequest({
      userId: user?.id,
      name,
      email,
      topic: read("topic", 80) || "General question",
      message,
    });
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: publicErrorMessage(err, "Your message wasn't sent. Please try again.", "support") },
      { status: 500 }
    );
  }
}
