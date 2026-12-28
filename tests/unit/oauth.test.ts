import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OAuth2Client } from "google-auth-library";
import { getDb } from "@/lib/domain/db";
import {
  authenticateCredentials,
  createUserAccount,
  getUserById,
  updateUserProfileAndSettings,
} from "@/lib/auth/auth";
import {
  completeOAuthSignInOrLink,
  consumeOAuthTransaction,
  createMockAuthorizationCode,
  createOAuthTransaction,
  listLinkedOAuthAccounts,
  safeInternalPath,
  unlinkOAuthAccount,
  verifyMockAuthorizationCode,
} from "@/lib/auth/oauth";
import {
  buildProviderAuthorizeUrl,
  exchangeAndFetchOAuthProfile,
  getOAuthProvidersForUI,
  getProviderCredentials,
  isDevOAuthMockEnabled,
} from "@/lib/auth/oauth-providers";
import { resetDbConnectionForTests } from "@/lib/domain/db";
import crypto from "node:crypto";
import { POST as appleReturns } from "@/app/api/auth/oauth/[provider]/callback/route";

describe("OAuth Skeleton, Linking & Dev Mock Flow", () => {
  let tmpDir: string;
  let prevMockEnv: string | undefined;
  let prevNodeEnv: string | undefined;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ja-oauth-"));
    process.env.DATA_DIR = tmpDir;
    process.env.JA_DB_PATH = path.join(tmpDir, "oauth-test.db");
    prevMockEnv = process.env.ENABLE_DEV_OAUTH_MOCK;
    prevNodeEnv = process.env.NODE_ENV;
    process.env.ENABLE_DEV_OAUTH_MOCK = "true";
    await resetDbConnectionForTests();
  });

  afterEach(async () => {
    await resetDbConnectionForTests();
    if (prevMockEnv === undefined) delete process.env.ENABLE_DEV_OAUTH_MOCK;
    else process.env.ENABLE_DEV_OAUTH_MOCK = prevMockEnv;
    (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("sanitizes internal redirect paths and enforces single-use state+cookie transactions", async () => {
    expect(safeInternalPath("/portal?matter=123")).toBe("/portal?matter=123");
    expect(safeInternalPath("//evil.example")).toBe("/portal");
    expect(safeInternalPath("https://evil.example")).toBe("/portal");

    const tx = await createOAuthTransaction({
      provider: "google",
      intent: "login",
      nextPath: "/portal",
    });

    // Wrong tx cookie fails and burns the state
    expect(
      await consumeOAuthTransaction({
        state: tx.state,
        txId: "wrong-tx-cookie",
        provider: "google",
      })
    ).toBeNull();

    // Replay after burn fails
    expect(
      await consumeOAuthTransaction({
        state: tx.state,
        txId: tx.txId,
        provider: "google",
      })
    ).toBeNull();

    const tx2 = await createOAuthTransaction({
      provider: "microsoft",
      intent: "link",
      linkUserId: "user-123",
      nextPath: "/portal",
    });
    const consumed = await consumeOAuthTransaction({
      state: tx2.state,
      txId: tx2.txId,
      provider: "microsoft",
    });
    expect(consumed).toMatchObject({
      intent: "link",
      linkUserId: "user-123",
      nextPath: "/portal",
    });
  });

  it("issues and verifies dev mock authorization codes and disables mock mode in production", () => {
    expect(isDevOAuthMockEnabled()).toBe(true);
    expect(getOAuthProvidersForUI().every((p) => p.enabled)).toBe(true);

    const code = createMockAuthorizationCode({
      provider: "google",
      state: "state-abc",
      providerUserId: "google-sub-1",
      email: "Mock.User@Example.com",
      fullName: "Mock User",
      emailVerified: true,
    });

    const profile = verifyMockAuthorizationCode(code, "google", "state-abc");
    expect(profile).toEqual({
      providerUserId: "google-sub-1",
      email: "mock.user@example.com",
      fullName: "Mock User",
      emailVerified: true,
    });

    expect(() =>
      verifyMockAuthorizationCode(code, "github", "state-abc")
    ).toThrow(/does not match/i);

    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    expect(isDevOAuthMockEnabled()).toBe(false);
    expect(() =>
      verifyMockAuthorizationCode(code, "google", "state-abc")
    ).toThrow(/disabled/i);
  });

  it("registers new client accounts via OAuth without password, allows setting password later, and blocks unverified emails", async () => {
    await expect(
      completeOAuthSignInOrLink({
        intent: "login",
        provider: "microsoft",
        profile: {
          providerUserId: "ms-unverified",
          email: "unverified@example.com",
          fullName: "No Verify",
          emailVerified: false,
        },
      })
    ).rejects.toThrow(/verified email/i);

    const res = await completeOAuthSignInOrLink({
      intent: "login",
      provider: "google",
      profile: {
        providerUserId: "google-101",
        email: "oauth.client@example.com",
        fullName: "OAuth Client",
        emailVerified: true,
      },
    });
    expect(res.outcome).toBe("registered");
    expect(res.user.role).toBe("client");
    expect(res.user.hasPassword).toBe(false);

    // Password sign-in fails until user sets a workspace password
    const badPw = await authenticateCredentials(
      "oauth.client@example.com",
      "anything"
    );
    expect(badPw.ok).toBe(false);

    // OAuth-only user can set an initial password without supplying currentPassword
    const updated = await updateUserProfileAndSettings(res.user.id, {
      newPassword: "NewWorkspacePass123!",
    });
    expect(updated.hasPassword).toBe(true);

    const okPw = await authenticateCredentials(
      "oauth.client@example.com",
      "NewWorkspacePass123!"
    );
    expect(okPw.ok).toBe(true);
  });

  it("keeps GitHub working for people who already use it, and closes it to everyone else", async () => {
    const profile = {
      providerUserId: "gh-1",
      email: "octo@example.com",
      fullName: "Octo Client",
      emailVerified: true,
    };
    const signIn = () => completeOAuthSignInOrLink({ intent: "login", provider: "github", profile });
    await expect(signIn()).rejects.toThrow(/can't be created this way/i);

    const user = await createUserAccount({
      email: "octo@example.com",
      fullName: "Octo Client",
      password: "OctoPass123!",
      role: "client",
    });
    await expect(
      completeOAuthSignInOrLink({
        intent: "link",
        linkUserId: user.id,
        currentSessionUserId: user.id,
        provider: "github",
        profile,
      })
    ).rejects.toThrow(/no longer be connected/i);

    // A connection made before the change.
    const db = await getDb();
    await db.run(
      `INSERT INTO oauth_accounts (id, user_id, provider, provider_user_id, provider_email, created_at)
       VALUES ('old-link', ?, 'github', 'gh-1', 'octo@example.com', '2026-01-01T00:00:00.000Z')`,
      user.id
    );
    expect((await signIn()).user.id).toBe(user.id);
  });

  it("protects privileged roles from silent auto-link while allowing explicit link-later & safe unlink", async () => {
    const attorney = await createUserAccount({
      email: "counsel@pinnacle.example",
      fullName: "Amanda Todd",
      password: "AttorneyPass123!",
      role: "attorney",
    });

    // Unlinked OAuth login matching attorney email must be blocked until explicitly linked
    await expect(
      completeOAuthSignInOrLink({
        intent: "login",
        provider: "google",
        profile: {
          providerUserId: "google-attorney-1",
          email: "counsel@pinnacle.example",
          fullName: "Amanda Todd",
          emailVerified: true,
        },
      })
    ).rejects.toThrow(/Account Settings/i);

    // Attorney signs in and explicitly links a personal Gmail / GitHub account later
    const linkedRes = await completeOAuthSignInOrLink({
      intent: "link",
      linkUserId: attorney.id,
      currentSessionUserId: attorney.id,
      provider: "google",
      profile: {
        providerUserId: "google-attorney-1",
        email: "amanda.personal@gmail.com",
        fullName: "Amanda Todd",
        emailVerified: true,
      },
    });
    expect(linkedRes.outcome).toBe("linked");

    // Now the attorney can sign in using that linked Google identity
    const loginRes = await completeOAuthSignInOrLink({
      intent: "login",
      provider: "google",
      profile: {
        providerUserId: "google-attorney-1",
        email: "amanda.personal@gmail.com",
        fullName: "Amanda Todd",
        emailVerified: true,
      },
    });
    expect(loginRes.outcome).toBe("login");
    expect(loginRes.user.id).toBe(attorney.id);
    expect(loginRes.user.role).toBe("attorney");

    // Another user cannot hijack/link the same providerUserId
    const otherClient = await createUserAccount({
      email: "other@example.com",
      fullName: "Other User",
      password: "Password123!",
    });
    await expect(
      completeOAuthSignInOrLink({
        intent: "link",
        linkUserId: otherClient.id,
        currentSessionUserId: otherClient.id,
        provider: "google",
        profile: {
          providerUserId: "google-attorney-1",
          email: "amanda.personal@gmail.com",
          emailVerified: true,
        },
      })
    ).rejects.toThrow(/already linked/i);

    // Attorney has a password, so unlinking Google succeeds
    await unlinkOAuthAccount(attorney.id, "google");
    expect(await listLinkedOAuthAccounts(attorney.id)).toEqual([]);

    // OAuth-only user without password cannot unlink their sole provider
    const oauthOnly = await completeOAuthSignInOrLink({
      intent: "login",
      provider: "microsoft",
      profile: {
        providerUserId: "ms-only-1",
        email: "ms.only@example.com",
        fullName: "MS Only",
        emailVerified: true,
      },
    });
    expect((await getUserById(oauthOnly.user.id))?.hasPassword).toBe(false);
    await expect(
      unlinkOAuthAccount(oauthOnly.user.id, "microsoft")
    ).rejects.toThrow(/only sign-in method/i);
  });

  it("trusts a Microsoft email only when Microsoft vouches for it", async () => {
    vi.stubEnv("MICROSOFT_CLIENT_ID", "ms-id");
    vi.stubEnv("MICROSOFT_CLIENT_SECRET", "ms-secret");
    const verified = async (claims: object, tenant = "common") => {
      vi.stubEnv("MICROSOFT_TENANT_ID", tenant);
      const token = `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.x`;
      vi.stubGlobal("fetch", async (url: string) =>
        Response.json(
          String(url).includes("/token")
            ? { access_token: "a", id_token: token }
            : { sub: "ms-1", email: "victim@example.com" }
        )
      );
      return (
        await exchangeAndFetchOAuthProfile({
          providerId: "microsoft", code: "c", redirectUri: "https://x.example/cb", codeVerifier: "v",
        })
      ).emailVerified;
    };
    try {
      expect(await verified({ tid: "11111111-2222-3333-4444-555555555555" })).toBe(false);
      expect(await verified({ tid: "11111111-2222-3333-4444-555555555555", xms_edov: false })).toBe(false);
      expect(await verified({ tid: "11111111-2222-3333-4444-555555555555", xms_edov: true })).toBe(true);
      expect(await verified({ tid: "9188040d-6c67-4c5b-b112-36a304b66dad" })).toBe(true);
      expect(await verified({}, "11111111-2222-3333-4444-555555555555")).toBe(true);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it("signs Apple's secret from the key, and brings the browser back with its cookies", async () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
    vi.stubEnv("APPLE_CLIENT_ID", "tech.example.web");
    vi.stubEnv("APPLE_CLIENT_SECRET", "");
    vi.stubEnv("APPLE_TEAM_ID", "TEAM123");
    vi.stubEnv("APPLE_KEY_ID", "KEY123");
    vi.stubEnv(
      "APPLE_PRIVATE_KEY",
      privateKey.export({ type: "pkcs8", format: "pem" }).toString().replace(/\n/g, "\\n")
    );
    try {
      const { clientSecret, configured } = getProviderCredentials("apple");
      expect(configured).toBe(true);
      const [head, body, signature] = clientSecret.split(".");
      expect(
        crypto.verify(
          "sha256",
          Buffer.from(`${head}.${body}`),
          { key: publicKey, dsaEncoding: "ieee-p1363" },
          Buffer.from(signature, "base64url")
        )
      ).toBe(true);
      expect(JSON.parse(Buffer.from(body, "base64url").toString())).toMatchObject({
        iss: "TEAM123", sub: "tech.example.web", aud: "https://appleid.apple.com",
      });
    } finally {
      vi.unstubAllEnvs();
    }

    const res = await appleReturns(
      new Request("https://app.example.com/api/auth/oauth/apple/callback", {
        method: "POST",
        headers: { host: "app.example.com", "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code: "abc", state: "xyz", user: JSON.stringify({ name: { firstName: "Dana", lastName: "Lin" } }),
        }),
      }),
      { params: Promise.resolve({ provider: "apple" }) }
    );
    // 303 turns it into an ordinary visit, which carries the sign-in cookie.
    expect(res.status).toBe(303);
    const to = new URL(res.headers.get("location")!);
    expect(to.pathname + to.search).toBe("/api/auth/oauth/apple/callback?code=abc&state=xyz");
    expect(res.headers.get("set-cookie")).toContain("ja_oauth_name=Dana%20Lin");
  });

  it("shows unfinished sign-ins while developing, and never to visitors", () => {
    vi.stubEnv("ENABLE_DEV_OAUTH_MOCK", "false");
    for (const id of ["GOOGLE", "APPLE", "MICROSOFT", "LINKEDIN"]) vi.stubEnv(`${id}_CLIENT_ID`, "");
    try {
      vi.stubEnv("NODE_ENV", "development");
      expect(getOAuthProvidersForUI().filter((p) => p.setupHint).map((p) => p.name)).toEqual([
        "Google", "Apple", "Microsoft", "LinkedIn",
      ]);
      vi.stubEnv("NODE_ENV", "production");
      expect(getOAuthProvidersForUI().some((p) => p.setupHint || p.enabled)).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("builds Google OAuth PKCE authorize URL and verifies Google ID tokens via google-auth-library", async () => {
    const prevId = process.env.GOOGLE_CLIENT_ID;
    const prevSecret = process.env.GOOGLE_CLIENT_SECRET;
    try {
      process.env.GOOGLE_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com";
      process.env.GOOGLE_CLIENT_SECRET = "test-google-client-secret";

      const authUrl = new URL(
        buildProviderAuthorizeUrl({
          providerId: "google",
          redirectUri: "http://localhost:3000/api/auth/oauth/google/callback",
          state: "state-xyz",
          codeChallenge: "challenge-123",
        })
      );
      expect(authUrl.origin).toBe("https://accounts.google.com");
      expect(authUrl.searchParams.get("client_id")).toBe(
        "test-google-client-id.apps.googleusercontent.com"
      );
      expect(authUrl.searchParams.get("code_challenge")).toBe("challenge-123");
      expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256");
      expect(authUrl.searchParams.get("scope")).toContain("openid");
      expect(authUrl.searchParams.get("scope")).toContain("email");
      expect(authUrl.searchParams.get("scope")).toContain("profile");
      expect(authUrl.searchParams.get("scope")).not.toContain("calendar");

      const getTokenSpy = vi
        .spyOn(OAuth2Client.prototype, "getToken")
        .mockResolvedValue({
          tokens: {
            id_token: "mock-google-id-token",
            access_token: "mock-google-access-token",
          },
          res: null,
        } as never);
      const verifySpy = vi
        .spyOn(OAuth2Client.prototype, "verifyIdToken")
        .mockResolvedValue({
          getPayload: () => ({
            sub: "google-sub-999",
            email: "verified.google@example.com",
            email_verified: true,
            name: "Google Verified User",
          }),
        } as never);

      try {
        const profile = await exchangeAndFetchOAuthProfile({
          providerId: "google",
          code: "auth-code-1",
          redirectUri: "http://localhost:3000/api/auth/oauth/google/callback",
          codeVerifier: "verifier-123",
        });

        expect(getTokenSpy).toHaveBeenCalledWith({
          code: "auth-code-1",
          codeVerifier: "verifier-123",
          redirect_uri: "http://localhost:3000/api/auth/oauth/google/callback",
        });
        expect(verifySpy).toHaveBeenCalledWith({
          idToken: "mock-google-id-token",
          audience: "test-google-client-id.apps.googleusercontent.com",
        });
        expect(profile).toEqual({
          providerUserId: "google-sub-999",
          email: "verified.google@example.com",
          fullName: "Google Verified User",
          emailVerified: true,
        });
      } finally {
        getTokenSpy.mockRestore();
        verifySpy.mockRestore();
      }
    } finally {
      if (prevId === undefined) delete process.env.GOOGLE_CLIENT_ID;
      else process.env.GOOGLE_CLIENT_ID = prevId;
      if (prevSecret === undefined) delete process.env.GOOGLE_CLIENT_SECRET;
      else process.env.GOOGLE_CLIENT_SECRET = prevSecret;
    }
  });
});
