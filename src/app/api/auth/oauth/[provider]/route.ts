import { NextResponse } from "next/server";
import {
  getCurrentUser,
  isSecureRequest,
  sessionCookieOptions,
} from "@/lib/auth/auth";
import {
  createOAuthTransaction,
  OAUTH_TX_COOKIE_NAME,
  resolveRequestOrigin,
  safeInternalPath,
} from "@/lib/auth/oauth";
import {
  buildProviderAuthorizeUrl,
  getProviderCredentials,
  isDevOAuthMockEnabled,
  isOAuthProviderId,
  OAUTH_PROVIDER_DEFINITIONS,
} from "@/lib/auth/oauth-providers";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ provider: string }> }
) {
  const { provider: rawProvider } = await params;
  const url = new URL(req.url);
  const origin = resolveRequestOrigin(req);
  const nextPath = safeInternalPath(url.searchParams.get("next"));
  const intent = url.searchParams.get("intent") === "link" ? "link" : "login";

  if (!isOAuthProviderId(rawProvider)) {
    const dest = new URL("/login", origin);
    dest.searchParams.set("oauthError", "Unsupported sign-in provider.");
    return NextResponse.redirect(dest);
  }

  const def = OAUTH_PROVIDER_DEFINITIONS[rawProvider];
  const { configured } = getProviderCredentials(rawProvider);
  const mockAvailable = isDevOAuthMockEnabled();

  if (!configured && !mockAvailable) {
    const dest = new URL(intent === "link" ? nextPath : "/login", origin);
    dest.searchParams.set(
      "oauthError",
      `${def.name} login is not configured yet. Set ${def.envClientId} and ${def.envClientSecret} (or ENABLE_DEV_OAUTH_MOCK=true locally to test without credentials).`
    );
    return NextResponse.redirect(dest);
  }

  let linkUserId: string | undefined;
  if (intent === "link") {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      const dest = new URL("/login", origin);
      dest.searchParams.set("next", nextPath);
      dest.searchParams.set(
        "oauthError",
        "Sign in first to link a social provider to your account."
      );
      return NextResponse.redirect(dest);
    }
    linkUserId = currentUser.id;
  }

  const tx = await createOAuthTransaction({
    provider: rawProvider,
    intent,
    linkUserId,
    nextPath,
  });

  const redirectUri = `${origin}/api/auth/oauth/${rawProvider}/callback`;
  const targetUrl = configured
    ? buildProviderAuthorizeUrl({
        providerId: rawProvider,
        redirectUri,
        state: tx.state,
        codeChallenge: tx.codeChallenge,
      })
    : `${origin}/oauth-mock?provider=${encodeURIComponent(
        rawProvider
      )}&state=${encodeURIComponent(tx.state)}&intent=${encodeURIComponent(
        intent
      )}`;

  const res = NextResponse.redirect(targetUrl);
  res.cookies.set(OAUTH_TX_COOKIE_NAME, tx.txId, {
    ...sessionCookieOptions(req, new Date(tx.expiresAt)),
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureRequest(req),
  });
  return res;
}
