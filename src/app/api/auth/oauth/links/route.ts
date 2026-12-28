import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/auth";
import { listLinkedOAuthAccounts, unlinkOAuthAccount } from "@/lib/auth/oauth";
import {
  getOAuthProvidersForUI,
  isOAuthProviderId,
} from "@/lib/auth/oauth-providers";
import { UserFacingError } from "@/lib/errors";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  }
  const linked = await listLinkedOAuthAccounts(user.id);
  const providers = getOAuthProvidersForUI();
  return NextResponse.json({ providers, linked });
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as { provider?: string };
    const provider = String(body.provider || "");
    if (!isOAuthProviderId(provider)) {
      return NextResponse.json(
        { error: "Unsupported provider." },
        { status: 400 }
      );
    }
    await unlinkOAuthAccount(user.id, provider);
    const linked = await listLinkedOAuthAccounts(user.id);
    return NextResponse.json({ linked });
  } catch (err) {
    if (err instanceof UserFacingError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return NextResponse.json(
      { error: "Unable to unlink provider." },
      { status: 500 }
    );
  }
}
