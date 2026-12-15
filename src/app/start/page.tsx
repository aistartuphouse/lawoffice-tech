import { connection } from "next/server";
import { ensureEnvAdminBootstrapped, getCurrentUser } from "@/lib/auth/auth";
import { StartIntakeFunnel } from "@/components/start/StartIntakeFunnel";

export default async function StartPage() {
  await connection();
  await ensureEnvAdminBootstrapped();
  const user = await getCurrentUser();
  return <StartIntakeFunnel initialUser={user} />;
}
