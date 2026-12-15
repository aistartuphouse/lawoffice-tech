import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ensureEnvAdminBootstrapped, getCurrentUser } from "@/lib/auth/auth";
import { AppShell } from "@/components/AppShell";

export default async function PortalPage({
  searchParams,
}: {
  searchParams: Promise<{ matter?: string }>;
}) {
  await connection();
  await ensureEnvAdminBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login?next=/portal");
  }
  const params = await searchParams;
  const matterId =
    typeof params.matter === "string" && params.matter.trim()
      ? params.matter.trim()
      : undefined;

  return <AppShell user={user} initialMatterId={matterId} />;
}
