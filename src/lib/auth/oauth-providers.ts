import crypto from "node:crypto";
import { CodeChallengeMethod, OAuth2Client } from "google-auth-library";
import type {
  OAuthProviderId,
  OAuthProviderPublicInfo,
} from "@/lib/domain/types";

export interface OAuthProviderDefinition {
  id: OAuthProviderId;
  name: string;
  envClientId: string;
  envClientSecret: string;
  authorizationUrl: string;
  tokenUrl: string;
  userInfoUrl?: string;
  scopes: string[];
  pkce: boolean;
  responseMode?: "query" | "form_post";
}

export interface OAuthNormalizedProfile {
  providerUserId: string;
  email?: string;
  fullName?: string;
  emailVerified: boolean;
}

export const OAUTH_PROVIDER_DEFINITIONS: Record<
  OAuthProviderId,
  OAuthProviderDefinition
> = {
  google: {
    id: "google",
    name: "Google",
    envClientId: "GOOGLE_CLIENT_ID",
    envClientSecret: "GOOGLE_CLIENT_SECRET",
    authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    userInfoUrl: "https://openidconnect.googleapis.com/v1/userinfo",
    scopes: ["openid", "email", "profile"],
    pkce: true,
  },
  microsoft: {
    id: "microsoft",
    name: "Microsoft",
    envClientId: "MICROSOFT_CLIENT_ID",
    envClientSecret: "MICROSOFT_CLIENT_SECRET",
    authorizationUrl:
      "https://login.microsoftonline.com/{tenant}/oauth2/v2.0/authorize",
    tokenUrl: "https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token",
    userInfoUrl: "https://graph.microsoft.com/oidc/userinfo",
    scopes: ["openid", "email", "profile"],
    pkce: true,
  },
  apple: {
    id: "apple",
    name: "Apple",
    envClientId: "APPLE_CLIENT_ID",
    envClientSecret: "APPLE_CLIENT_SECRET",
    authorizationUrl: "https://appleid.apple.com/auth/authorize",
    tokenUrl: "https://appleid.apple.com/auth/token",
    scopes: ["name", "email"],
    pkce: false,
    responseMode: "form_post",
  },
  github: {
    id: "github",
    name: "GitHub",
    envClientId: "GITHUB_CLIENT_ID",
    envClientSecret: "GITHUB_CLIENT_SECRET",
    authorizationUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: "https://github.com/login/oauth/access_token",
    userInfoUrl: "https://api.github.com/user",
    scopes: ["read:user", "user:email"],
    pkce: true,
  },
  linkedin: {
    id: "linkedin",
    name: "LinkedIn",
    envClientId: "LINKEDIN_CLIENT_ID",
    envClientSecret: "LINKEDIN_CLIENT_SECRET",
    authorizationUrl: "https://www.linkedin.com/oauth/v2/authorization",
    tokenUrl: "https://www.linkedin.com/oauth/v2/accessToken",
    userInfoUrl: "https://api.linkedin.com/v2/userinfo",
    scopes: ["openid", "profile", "email"],
    pkce: false,
  },
};

export const OAUTH_PROVIDER_ORDER: OAuthProviderId[] = [
  "google",
  "apple",
  "microsoft",
  "linkedin",
  "github",
];

/**
 * No longer offered to new people. Anyone who already signs in this way still can,
 * and is asked to add a password or another sign-in.
 */
export const RETIRED_OAUTH_PROVIDERS: readonly OAuthProviderId[] = ["github"];

export function isRetiredOAuthProvider(id: OAuthProviderId): boolean {
  return RETIRED_OAUTH_PROVIDERS.includes(id);
}

export function isOAuthProviderId(value: string): value is OAuthProviderId {
  return value in OAUTH_PROVIDER_DEFINITIONS;
}

export function isDevOAuthMockEnabled(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.ENABLE_DEV_OAUTH_MOCK === "true"
  );
}

/**
 * Apple has no fixed secret. It wants a short-lived token signed with the key
 * from the developer account, so one is made for each request.
 */
function signAppleClientSecret(clientId: string): string {
  const teamId = process.env.APPLE_TEAM_ID?.trim();
  const keyId = process.env.APPLE_KEY_ID?.trim();
  const privateKey = process.env.APPLE_PRIVATE_KEY?.replace(/\\n/g, "\n").trim();
  if (!clientId || !teamId || !keyId || !privateKey) return "";
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${encode({ alg: "ES256", kid: keyId })}.${encode({
    iss: teamId,
    iat: now,
    exp: now + 300,
    aud: "https://appleid.apple.com",
    sub: clientId,
  })}`;
  try {
    const signature = crypto.sign("sha256", Buffer.from(unsigned), {
      key: privateKey,
      dsaEncoding: "ieee-p1363",
    });
    return `${unsigned}.${signature.toString("base64url")}`;
  } catch {
    console.error("[oauth] APPLE_PRIVATE_KEY could not be read. Paste the whole .p8 file.");
    return "";
  }
}

export function getProviderCredentials(providerId: OAuthProviderId): {
  clientId: string;
  clientSecret: string;
  configured: boolean;
} {
  const def = OAUTH_PROVIDER_DEFINITIONS[providerId];
  const clientId = process.env[def.envClientId]?.trim() || "";
  const clientSecret =
    process.env[def.envClientSecret]?.trim() ||
    (providerId === "apple" ? signAppleClientSecret(clientId) : "");
  return {
    clientId,
    clientSecret,
    configured: Boolean(clientId && clientSecret),
  };
}

export function getOAuthProvidersForUI(): OAuthProviderPublicInfo[] {
  const mockAvailable = isDevOAuthMockEnabled();
  return OAUTH_PROVIDER_ORDER.map((id) => {
    const def = OAUTH_PROVIDER_DEFINITIONS[id];
    const { configured } = getProviderCredentials(id);
    const envHint =
      id === "apple"
        ? "APPLE_CLIENT_ID, APPLE_TEAM_ID, APPLE_KEY_ID and APPLE_PRIVATE_KEY"
        : `${def.envClientId} and ${def.envClientSecret}`;
    const missing =
      !configured && !mockAvailable && !isRetiredOAuthProvider(id) && process.env.NODE_ENV !== "production";
    return {
      id: def.id,
      name: def.name,
      configured,
      mockAvailable,
      enabled: configured || mockAvailable,
      retired: isRetiredOAuthProvider(id) || undefined,
      envHint,
      setupHint: missing
        ? `${def.name} sign-in needs its keys first. Add ${envHint} to .env.local and restart the app. Visitors won't see this button until then.`
        : undefined,
    };
  });
}

/** The tenant Microsoft puts every personal account in. */
const MICROSOFT_PERSONAL_TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad";

/**
 * Anyone can run a Microsoft organization and write any email address on its
 * accounts, so the address alone proves nothing. It counts when Microsoft vouches
 * for it, or when only one chosen organization can sign in here.
 */
function microsoftVouchesForEmail(claims: Record<string, unknown>): boolean {
  const edov = claims.xms_edov;
  if (edov === true || edov === 1 || edov === "1" || edov === "true") return true;
  if (claims.tid === MICROSOFT_PERSONAL_TENANT) return true;
  const tenant = process.env.MICROSOFT_TENANT_ID?.trim().toLowerCase() || "common";
  return !["common", "organizations", "consumers"].includes(tenant);
}

function resolveMicrosoftUrl(template: string): string {
  const tenant = process.env.MICROSOFT_TENANT_ID?.trim() || "common";
  return template.replace("{tenant}", encodeURIComponent(tenant));
}

export function buildProviderAuthorizeUrl(input: {
  providerId: OAuthProviderId;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const def = OAUTH_PROVIDER_DEFINITIONS[input.providerId];
  const { clientId, configured } = getProviderCredentials(input.providerId);
  if (!configured) {
    throw new Error(`${def.name} OAuth client credentials are not configured.`);
  }

  if (input.providerId === "google") {
    const oauthClient = new OAuth2Client({
      clientId,
      redirectUri: input.redirectUri,
    });
    return oauthClient.generateAuthUrl({
      access_type: "online",
      scope: def.scopes,
      state: input.state,
      code_challenge: input.codeChallenge,
      code_challenge_method: CodeChallengeMethod.S256,
      prompt: "select_account",
    });
  }

  const baseUrl =
    input.providerId === "microsoft"
      ? resolveMicrosoftUrl(def.authorizationUrl)
      : def.authorizationUrl;
  const url = new URL(baseUrl);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", def.scopes.join(" "));
  url.searchParams.set("state", input.state);

  if (def.pkce) {
    url.searchParams.set("code_challenge", input.codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");
  }
  if (def.responseMode) {
    url.searchParams.set("response_mode", def.responseMode);
  }

  return url.toString();
}

function decodeJwtPayload(jwtToken: string): Record<string, unknown> {
  const parts = jwtToken.split(".");
  if (parts.length < 2) {
    throw new Error("Invalid ID token returned by provider.");
  }
  const raw = Buffer.from(parts[1], "base64url").toString("utf8");
  return JSON.parse(raw) as Record<string, unknown>;
}

export async function exchangeAndFetchOAuthProfile(input: {
  providerId: OAuthProviderId;
  code: string;
  redirectUri: string;
  codeVerifier: string;
  appleUserName?: string;
}): Promise<OAuthNormalizedProfile> {
  const def = OAUTH_PROVIDER_DEFINITIONS[input.providerId];
  const { clientId, clientSecret, configured } = getProviderCredentials(
    input.providerId
  );
  if (!configured) {
    throw new Error(`${def.name} OAuth client credentials are not configured.`);
  }

  if (input.providerId === "google") {
    const oauthClient = new OAuth2Client({
      clientId,
      clientSecret,
      redirectUri: input.redirectUri,
    });
    const { tokens } = await oauthClient.getToken({
      code: input.code,
      codeVerifier: input.codeVerifier,
      redirect_uri: input.redirectUri,
    });

    if (tokens.id_token) {
      const ticket = await oauthClient.verifyIdToken({
        idToken: tokens.id_token,
        audience: clientId,
      });
      const payload = ticket.getPayload();
      if (!payload?.sub) {
        throw new Error("Google ID token is missing a subject identifier.");
      }

      let email = payload.email;
      let fullName = payload.name;
      let emailVerified = Boolean(payload.email_verified);

      if ((!email || !fullName) && tokens.access_token && def.userInfoUrl) {
        const infoRes = await fetch(def.userInfoUrl, {
          headers: {
            Authorization: `Bearer ${tokens.access_token}`,
            Accept: "application/json",
          },
        });
        if (infoRes.ok) {
          const info = (await infoRes.json()) as Record<string, unknown>;
          if (!email && info.email) email = String(info.email);
          if (!fullName && info.name) fullName = String(info.name);
          if (!emailVerified && info.email_verified === true) {
            emailVerified = true;
          }
        }
      }

      return {
        providerUserId: payload.sub,
        email,
        fullName,
        emailVerified,
      };
    }

    if (!tokens.access_token || !def.userInfoUrl) {
      throw new Error("Google did not return an ID token or access token.");
    }
    const infoRes = await fetch(def.userInfoUrl, {
      headers: {
        Authorization: `Bearer ${tokens.access_token}`,
        Accept: "application/json",
      },
    });
    if (!infoRes.ok) {
      throw new Error(`Google userinfo request failed (HTTP ${infoRes.status}).`);
    }
    const info = (await infoRes.json()) as Record<string, unknown>;
    return {
      providerUserId: String(info.sub || ""),
      email: info.email ? String(info.email) : undefined,
      fullName: info.name ? String(info.name) : undefined,
      emailVerified: info.email_verified === true || info.email_verified === "true",
    };
  }

  const tokenUrl =
    input.providerId === "microsoft"
      ? resolveMicrosoftUrl(def.tokenUrl)
      : def.tokenUrl;

  const form = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code: input.code,
    redirect_uri: input.redirectUri,
    grant_type: "authorization_code",
  });
  if (def.pkce) {
    form.set("code_verifier", input.codeVerifier);
  }

  const tokenRes = await fetch(tokenUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: form.toString(),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => "");
    throw new Error(
      `Token exchange failed for ${def.name} (HTTP ${tokenRes.status}): ${errText.slice(0, 200)}`
    );
  }

  const tokenData = (await tokenRes.json()) as {
    access_token?: string;
    id_token?: string;
    error?: string;
  };
  if (tokenData.error) {
    throw new Error(`Provider token error: ${tokenData.error}`);
  }

  if (input.providerId === "apple") {
    if (!tokenData.id_token) {
      throw new Error("Apple did not return an ID token.");
    }
    const claims = decodeJwtPayload(tokenData.id_token);
    if (claims.aud && String(claims.aud) !== clientId) {
      throw new Error("Apple ID token audience mismatch.");
    }
    const exp = Number(claims.exp || 0);
    if (exp && exp * 1000 <= Date.now()) {
      throw new Error("Apple ID token has expired.");
    }
    return {
      providerUserId: String(claims.sub || ""),
      email: claims.email ? String(claims.email) : undefined,
      fullName: input.appleUserName || undefined,
      emailVerified:
        claims.email_verified === true || claims.email_verified === "true",
    };
  }

  const accessToken = tokenData.access_token;
  if (!accessToken) {
    throw new Error(`${def.name} did not return an access token.`);
  }

  if (input.providerId === "github") {
    const [userRes, emailsRes] = await Promise.all([
      fetch("https://api.github.com/user", {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "LawOfficeTech-OAuth",
        },
      }),
      fetch("https://api.github.com/user/emails", {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "LawOfficeTech-OAuth",
        },
      }),
    ]);
    if (!userRes.ok) {
      throw new Error(`GitHub user lookup failed (HTTP ${userRes.status}).`);
    }
    const ghUser = (await userRes.json()) as {
      id?: number | string;
      name?: string;
      login?: string;
      email?: string;
    };
    let email = ghUser.email;
    let emailVerified = false;
    if (emailsRes.ok) {
      const emails = (await emailsRes.json()) as Array<{
        email: string;
        primary: boolean;
        verified: boolean;
      }>;
      const primaryVerified =
        emails.find((e) => e.primary && e.verified) ||
        emails.find((e) => e.verified);
      if (primaryVerified) {
        email = primaryVerified.email;
        emailVerified = true;
      }
    }
    return {
      providerUserId: String(ghUser.id || ""),
      email,
      fullName: ghUser.name || ghUser.login,
      emailVerified,
    };
  }

  if (!def.userInfoUrl) {
    throw new Error(`Missing userInfoUrl for ${def.name}.`);
  }

  const infoRes = await fetch(def.userInfoUrl, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
  });
  if (!infoRes.ok) {
    throw new Error(`${def.name} userinfo request failed (HTTP ${infoRes.status}).`);
  }
  const info = (await infoRes.json()) as Record<string, unknown>;
  const idTokenClaims = tokenData.id_token
    ? decodeJwtPayload(tokenData.id_token)
    : {};

  const sub = String(info.sub || idTokenClaims.sub || "");
  const email = info.email
    ? String(info.email)
    : idTokenClaims.email
    ? String(idTokenClaims.email)
    : undefined;
  const fullName = info.name
    ? String(info.name)
    : idTokenClaims.name
    ? String(idTokenClaims.name)
    : undefined;
  const rawVerified = info.email_verified ?? idTokenClaims.email_verified;
  const emailVerified =
    rawVerified === true ||
    rawVerified === "true" ||
    (input.providerId === "microsoft" && Boolean(email) && microsoftVouchesForEmail(idTokenClaims));

  return {
    providerUserId: sub,
    email,
    fullName,
    emailVerified,
  };
}
