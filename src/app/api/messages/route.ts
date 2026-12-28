import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth/api-guard";
import { listInbox } from "@/lib/domain/case-activity";
import { listShareNews } from "@/lib/domain/share-requests";

/** The signed-in person's conversations, one per case, and requests to share a case. */
export async function GET() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const [threads, shareRequests] = await Promise.all([
    listInbox(auth.user.id),
    listShareNews(auth.user),
  ]);
  return NextResponse.json({
    threads,
    shareRequests,
    unread: threads.reduce((n, t) => n + t.unread, 0),
  });
}
