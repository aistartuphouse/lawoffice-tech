import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ensureEnvAdminBootstrapped, getCurrentUser } from "@/lib/auth/auth";
import { AuthScreen } from "@/components/auth/AuthScreen";

function safeInternalPath(raw?: string): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) {
    return "/portal";
  }
  return raw;
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  await connection();
  await ensureEnvAdminBootstrapped();
  const params = await searchParams;
  const nextPath = safeInternalPath(params.next);
  const user = await getCurrentUser();
  if (user) {
    redirect(nextPath);
  }
  return <AuthScreen nextPath={nextPath} />;
}
