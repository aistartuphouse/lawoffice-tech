import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/auth";
import { AttorneyPreview } from "@/components/previews/AttorneyPreview";

export default async function AttorneyPage() {
  await connection();
  const user = await getCurrentUser();
  if (user && (user.role === "attorney" || user.role === "staff")) {
    redirect("/portal");
  }
  return <AttorneyPreview isSignedIn={Boolean(user)} />;
}
