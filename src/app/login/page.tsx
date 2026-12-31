import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ensureEnvAdminBootstrapped, getCurrentUser } from "@/lib/auth/auth";
import { safeInternalPath } from "@/lib/auth/oauth";
import { getOAuthProvidersForUI } from "@/lib/auth/oauth-providers";
import { LAST_SIGN_IN_COOKIE } from "@/lib/cookie-choice";
import { AuthScreen } from "@/components/auth/AuthScreen";

export const metadata: Metadata = { title: "Sign In" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; oauthError?: string }>;
}) {
  await connection();
  await ensureEnvAdminBootstrapped();
  const params = await searchParams;
  const nextPath = safeInternalPath(params.next);
  const user = await getCurrentUser();
  if (user) {
    redirect(nextPath);
  }
  const providers = getOAuthProvidersForUI();
  return (
    <AuthScreen
      nextPath={nextPath}
      providers={providers}
      initialError={params.oauthError}
      lastUsed={(await cookies()).get(LAST_SIGN_IN_COOKIE)?.value}
    />
  );
}
