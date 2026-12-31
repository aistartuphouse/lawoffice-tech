import type { Metadata } from "next";
import { connection } from "next/server";
import { ensureEnvAdminBootstrapped, getCurrentUser } from "@/lib/auth/auth";
import { MarketingLanding } from "@/components/marketing/MarketingLanding";

export const metadata: Metadata = {
  title: { absolute: "lawoffice.tech | AI legal tools, with attorneys when you need one" },
};

export default async function HomePage() {
  await connection();
  await ensureEnvAdminBootstrapped();
  const user = await getCurrentUser();
  return (
    <MarketingLanding
      isSignedIn={Boolean(user)}
      userName={user?.fullName}
    />
  );
}
