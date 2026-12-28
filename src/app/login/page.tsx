import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ensureEnvAdminBootstrapped, getCurrentUser } from "@/lib/auth/auth";
import { safeInternalPath } from "@/lib/auth/oauth";
import { getOAuthProvidersForUI } from "@/lib/auth/oauth-providers";
import { AuthScreen } from "@/components/auth/AuthScreen";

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
    />
  );
}
