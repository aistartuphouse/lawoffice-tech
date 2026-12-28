import { redirect } from "next/navigation";

/** The attorney dashboard is part of the portal, which asks for sign-in when needed. */
export default function AttorneyPage() {
  redirect("/portal");
}
