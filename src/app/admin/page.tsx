import { redirect } from "next/navigation";

/** The admin dashboard is part of the portal, which asks for sign-in when needed. */
export default function AdminPage() {
  redirect("/portal");
}
