import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  consumeAuthRateLimit,
  createSession,
  getCurrentUser,
  rememberSignIn,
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
import { UserFacingError, publicErrorMessage } from "@/lib/errors";

/** The name Apple sends once, kept for the one step between its answer and ours. */
const APPLE_NAME_COOKIE = "ja_oauth_name";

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
    res.cookies.set(APPLE_NAME_COOKIE, "", sessionCookieOptions(req, new Date(0)));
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
        : "The other company couldn't finish signing you in. Please try again.";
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
          appleUserName:
            rawProvider === "apple" ? cookieStore.get(APPLE_NAME_COOKIE)?.value : undefined,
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
    rememberSignIn(req, res, rawProvider);
    return clearTxCookie(res);
  } catch (err) {
    const msg = publicErrorMessage(
      err,
      "We couldn't finish signing you in. Please try again, or use your email and password.",
      "oauth.callback"
    );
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
  });
}

/**
 * Apple answers with a form sent from its own site, and browsers leave our cookies
 * out of that. Sending the browser on to the normal address brings them back.
 */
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
  const dest = new URL(
    `/api/auth/oauth/${encodeURIComponent(provider)}/callback`,
    resolveRequestOrigin(req)
  );
  for (const key of ["code", "state", "error"]) {
    const value = form?.get(key);
    if (typeof value === "string" && value) dest.searchParams.set(key, value);
  }
  const res = NextResponse.redirect(dest, 303);
  if (appleUserName) {
    res.cookies.set(
      APPLE_NAME_COOKIE,
      appleUserName.slice(0, 120),
      sessionCookieOptions(req, new Date(Date.now() + 5 * 60_000))
    );
  }
  return res;
}
