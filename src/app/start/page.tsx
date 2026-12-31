import type { Metadata } from "next";
import { connection } from "next/server";
import { ensureEnvAdminBootstrapped, getCurrentUser } from "@/lib/auth/auth";
import { StartIntakeFunnel } from "@/components/start/StartIntakeFunnel";

export const metadata: Metadata = { title: "Start Your Case" };

export default async function StartPage() {
  await connection();
  await ensureEnvAdminBootstrapped();
  const user = await getCurrentUser();
  return <StartIntakeFunnel initialUser={user} />;
}
