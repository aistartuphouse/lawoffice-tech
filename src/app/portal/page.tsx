import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ensureEnvAdminBootstrapped, getCurrentUser } from "@/lib/auth/auth";
import { AppShell } from "@/components/AppShell";

export const metadata: Metadata = { title: "Dashboard" };

export default async function PortalPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  await ensureEnvAdminBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    // Come back to the same case or page after signing in.
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(await searchParams)) {
      if (typeof value === "string") query.set(key, value);
    }
    const next = query.size ? `/portal?${query}` : "/portal";
    redirect(`/login?next=${encodeURIComponent(next)}`);
  }
  return <AppShell user={user} />;
}
