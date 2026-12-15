import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/auth";
import { AdminPreview } from "@/components/previews/AdminPreview";

export default async function AdminPage() {
  await connection();
  const user = await getCurrentUser();
  return <AdminPreview isSignedIn={Boolean(user)} />;
}
