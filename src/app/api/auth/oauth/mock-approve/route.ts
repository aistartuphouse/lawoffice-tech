import { NextResponse } from "next/server";
import { createMockAuthorizationCode } from "@/lib/auth/oauth";
import {
  isDevOAuthMockEnabled,
  isOAuthProviderId,
} from "@/lib/auth/oauth-providers";

export async function POST(req: Request) {
  if (!isDevOAuthMockEnabled()) {
    return NextResponse.json(
      { error: "Dev OAuth mock is disabled." },
      { status: 404 }
    );
  }

  try {
    const body = (await req.json()) as {
      provider?: string;
      state?: string;
      providerUserId?: string;
      email?: string;
      fullName?: string;
      emailVerified?: boolean;
      deny?: boolean;
    };

    const provider = String(body.provider || "");
    const state = String(body.state || "");
    if (!isOAuthProviderId(provider) || !state) {
      return NextResponse.json(
        { error: "Invalid mock OAuth request." },
        { status: 400 }
      );
    }

    if (body.deny) {
      return NextResponse.json({
        redirectTo: `/api/auth/oauth/${provider}/callback?error=access_denied&state=${encodeURIComponent(
          state
        )}`,
      });
    }

    const email = String(body.email || "").trim();
    const fullName = String(body.fullName || "").trim();
    const providerUserId =
      String(body.providerUserId || "").trim() ||
      `mock-${provider}-${email.toLowerCase()}`;

    if (!email || !fullName) {
      return NextResponse.json(
        { error: "Email and full name are required." },
        { status: 400 }
      );
    }

    const code = createMockAuthorizationCode({
      provider,
      state,
      providerUserId,
      email,
      fullName,
      emailVerified: body.emailVerified !== false,
    });

    return NextResponse.json({
      redirectTo: `/api/auth/oauth/${provider}/callback?code=${encodeURIComponent(
        code
      )}&state=${encodeURIComponent(state)}`,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to generate mock token.",
      },
      { status: 500 }
    );
  }
}
