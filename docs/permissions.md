# Who can do what

Checked on the server for every request. Hiding a button is never the protection.

| | Client | Attorney | Paralegal, Reviewer | Client support | Billing | Administrator | Owner |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Open a case | Their own or shared with them | Assigned | Assigned | No | No | All, logged | All, logged |
| Start a case | For themselves only | Yes | Yes | No | No | Yes | Yes |
| Upload files | Yes | Yes | Yes | No | No | Yes | Yes |
| Delete a file | Ones they uploaded | Yes | Yes | No | No | Yes | Yes |
| See strategy, memos, drafts | No | Yes | Yes | No | No | Yes | Yes |
| Read an approved document | Yes, once shared | Yes | Yes | No | No | Yes | Yes |
| Verify a draft | No | If they didn't write it | If they didn't write it | No | No | No | No |
| Approve a draft | No | If they didn't verify it | No | No | No | No | No |
| Confirm a case date | No | Yes | No | No | No | Yes | Yes |
| See Steve's likelihood estimate | Yes | Yes | Yes | No | No | Yes | Yes |
| Assess likelihood of success | No | Yes. A second attorney reviews | No | No | No | No | No |
| Answer contact requests | No | No | No | Yes | No | Yes | Yes |
| See plans and payments | Their own | Their own | Their own | Their own | All | All | All |
| Reassign cases | No | No | No | No | No | Yes | Yes |
| Change a client's account | Their own | No | No | No | No | Yes | Yes |
| Change a client's level | By buying a plan | No | No | No | No | Yes | Yes |
| Change or remove people who work here | No | No | No | No | No | No* | Yes |

"Owner" is a super administrator. Create the first with `node scripts/grant-super-admin.mjs`.

\* Until someone is made owner, any administrator can change roles, so a new installation isn't locked. **Make someone owner before launch.**

## Rules worth knowing

- **Staff duties** (`src/lib/auth/duties.ts`): staff created before duties existed count as paralegals.
- **Support and billing staff can't open cases**, even if an access record is left over. Support sees case name, client, docket number, stage and people for assigned cases, and nothing in them.
- **Clients can't start a case for someone else.** The owner comes from the signed-in account, on the website, through Steve and through the API. Attempts are logged.
- **Two locks on each case.** The route checks access, and the function that loads the case checks again.
- **Restricted documents.** If a client asks for a subpoena, a formal demand, a default notice, a mediation or arbitration request, a court paper or similar, nothing is written. Counsel gets one notice with the case context. Asking again doesn't add a second.
- **A level an administrator sets** (`given_level` on the account) counts before the plan being paid for, never changes a payment, and ends when the client buys another plan. Levels are shown but don't lock any feature yet.
- **Removing an account** deletes the sign-in and contact details. The name stays on work already done. It needs the owner's password and a reason, and it is refused while that person owns cases.
- **The security log can't be edited or deleted**, by anyone, through the app or in the database. Any administrator can export all of it as a CSV file, and each export is logged.

## Where to look in the code

`src/lib/auth/api-guard.ts` (`requireApiUser`, `requireMatterAccess`, `requireRole`, `requireDuty`), `src/lib/auth/super-admin.ts`, and `canUserAccessMatter` and `getMatterWorkspaceForUser` in `src/lib/domain/db.ts`.

Tests: `tests/unit/review-and-roles.test.ts`, `record-routes.test.ts`, `steve-actions.test.ts`, `client-attorney-views.test.ts`, `case-services.test.ts`.
