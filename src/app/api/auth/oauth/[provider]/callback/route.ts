import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  consumeAuthRateLimit,
  createSession,
  getCurrentUser,
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
} from "@/lib/auth/auth";
import {
  completeOAuthSignInOrLink,
  consumeOAuthTransaction,
  OAUTH_TX_COOKIE_NAME,
  resolveRequestOrigin,
  safeInternalPath,
  verifyMockAuthorizationCode,
} from "@/lib/auth/oauth";
import {
  exchangeAndFetchOAuthProfile,
  isDevOAuthMockEnabled,
  isOAuthProviderId,
} from "@/lib/auth/oauth-providers";
import { UserFacingError } from "@/lib/errors";

function buildErrorRedirect(
  origin: string,
  targetPath: string,
  message: string
): NextResponse {
  const dest = new URL(targetPath, origin);
  dest.searchParams.set("oauthError", message);
  return NextResponse.redirect(dest);
}

async function handleOAuthCallback(
  req: Request,
  rawProvider: string,
  payload: {
    code?: string;
    state?: string;
    error?: string;
    errorDescription?: string;
    appleUserName?: string;
  }
): Promise<NextResponse> {
  const origin = resolveRequestOrigin(req);

  const rate = await consumeAuthRateLimit(req, "login", 35, 10 * 60 * 1000);
  if (!rate.allowed) {
    return buildErrorRedirect(
      origin,
      "/login",
      "Too many sign-in attempts from this network. Please try again later."
    );
  }

  if (!isOAuthProviderId(rawProvider)) {
    return buildErrorRedirect(origin, "/login", "Unsupported sign-in provider.");
  }

  const cookieStore = await cookies();
  const txId = cookieStore.get(OAUTH_TX_COOKIE_NAME)?.value || "";

  const clearTxCookie = (res: NextResponse) => {
    res.cookies.set(
      OAUTH_TX_COOKIE_NAME,
      "",
      sessionCookieOptions(req, new Date(0))
    );
    return res;
  };

  if (payload.error) {
    const tx = payload.state
      ? await consumeOAuthTransaction({
          state: payload.state,
          txId,
          provider: rawProvider,
        })
      : null;
    const errorTarget = tx?.intent === "link" ? tx.nextPath : "/login";
    const msg =
      payload.error === "access_denied"
        ? "Sign-in was cancelled at the provider."
        : payload.errorDescription || `Provider sign-in error (${payload.error}).`;
    return clearTxCookie(buildErrorRedirect(origin, errorTarget, msg));
  }

  if (!payload.code || !payload.state) {
    return clearTxCookie(
      buildErrorRedirect(
        origin,
        "/login",
        "Missing authorization code or state from provider."
      )
    );
  }

  const tx = await consumeOAuthTransaction({
    state: payload.state,
    txId,
    provider: rawProvider,
  });

  if (!tx) {
    return clearTxCookie(
      buildErrorRedirect(
        origin,
        "/login",
        "Sign-in session expired or could not be verified. Please try again."
      )
    );
  }

  const errorTarget = tx.intent === "link" ? tx.nextPath : "/login";

  try {
    const isMockCode = payload.code.startsWith("mock.");
    const profile = isMockCode
      ? (() => {
          if (!isDevOAuthMockEnabled()) {
            throw new UserFacingError("Mock OAuth is disabled.");
          }
          return verifyMockAuthorizationCode(
            payload.code,
            rawProvider,
            payload.state
          );
        })()
      : await exchangeAndFetchOAuthProfile({
          providerId: rawProvider,
          code: payload.code,
          redirectUri: `${origin}/api/auth/oauth/${rawProvider}/callback`,
          codeVerifier: tx.codeVerifier,
          appleUserName: payload.appleUserName,
        });

    const currentUser =
      tx.intent === "link" ? await getCurrentUser() : null;

    const result = await completeOAuthSignInOrLink({
      intent: tx.intent,
      linkUserId: tx.linkUserId,
      currentSessionUserId: currentUser?.id,
      provider: rawProvider,
      profile,
    });

    const dest = new URL(safeInternalPath(tx.nextPath), origin);
    if (result.outcome === "linked") {
      dest.searchParams.set("oauthLinked", rawProvider);
      return clearTxCookie(NextResponse.redirect(dest));
    }

    const { token, expiresAt } = await createSession(
      result.user.id,
      req.headers.get("user-agent") || undefined
    );

    const res = NextResponse.redirect(dest);
    res.cookies.set(
      SESSION_COOKIE_NAME,
      token,
      sessionCookieOptions(req, new Date(expiresAt))
    );
    return clearTxCookie(res);
  } catch (err) {
    const msg =
      err instanceof UserFacingError
        ? err.message
        : err instanceof Error
        ? err.message
        : "Provider sign-in failed.";
    return clearTxCookie(buildErrorRedirect(origin, errorTarget, msg));
  }
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ provider: string }> }
) {
  const { provider } = await params;
  const url = new URL(req.url);
  return handleOAuthCallback(req, provider, {
    code: url.searchParams.get("code") || undefined,
    state: url.searchParams.get("state") || undefined,
    error: url.searchParams.get("error") || undefined,
    errorDescription: url.searchParams.get("error_description") || undefined,
  });
}

// Apple Sign In uses response_mode=form_post when requesting name/email scopes.
export async function POST(
  req: Request,
  { params }: { params: Promise<{ provider: string }> }
) {
  const { provider } = await params;
  const form = await req.formData().catch(() => null);
  let appleUserName: string | undefined;
  const rawUser = form?.get("user");
  if (typeof rawUser === "string") {
    try {
      const parsed = JSON.parse(rawUser) as {
        name?: { firstName?: string; lastName?: string };
      };
      const joined = [parsed.name?.firstName, parsed.name?.lastName]
        .filter(Boolean)
        .join(" ")
        .trim();
      if (joined) appleUserName = joined;
    } catch {
      // ignore malformed Apple user JSON
    }
  }
  return handleOAuthCallback(req, provider, {
    code: form?.get("code")?.toString() || undefined,
    state: form?.get("state")?.toString() || undefined,
    error: form?.get("error")?.toString() || undefined,
    errorDescription: form?.get("error_description")?.toString() || undefined,
    appleUserName,
  });
}
