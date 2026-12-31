import type { StaffDuty, UserAccount } from "@/lib/domain/types";

/*
 * What a staff member is there to do, and so what they can reach. People at the
 * help and billing desks never open cases. Everyone else on staff works only on
 * the cases they were added to. Safe to use in the browser.
 */

export const STAFF_DUTIES: Array<{ id: StaffDuty; label: string; can: string }> = [
  { id: "paralegal", label: "Paralegal", can: "Works on assigned cases, prepares documents and verifies other people's." },
  { id: "reviewer", label: "Reviewer", can: "Checks files, citations and drafts on assigned cases before an attorney does." },
  { id: "support", label: "Client support", can: "Answers contact requests and sees who is on the cases assigned to them. Can't open cases." },
  { id: "billing", label: "Billing", can: "Sees plans and payments. Can't open cases or contact requests." },
];

type Person = Pick<UserAccount, "role" | "staffDuty">;

/** Staff from before duties existed keep working on their cases. */
export const dutyOf = (u: Person): StaffDuty | null => (u.role === "staff" ? (u.staffDuty ?? "paralegal") : null);

export const isDeskStaff = (u: Person) => ["support", "billing"].includes(dutyOf(u) ?? "");

export const mayUseSupportDesk = (u: Person) => u.role === "admin" || dutyOf(u) === "support";
export const mayUseBillingDesk = (u: Person) => u.role === "admin" || dutyOf(u) === "billing";
/** Verifying and approving need legal training, which being an administrator doesn't show. */
export const mayVerifyDrafts = (u: Person) => u.role === "attorney" || (u.role === "staff" && !isDeskStaff(u));
