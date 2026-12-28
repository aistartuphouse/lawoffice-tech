# Redesign report

December 27, 2026, branch `Andrew`. Nothing is committed, pushed or deployed. No live billing, no emails sent, no accounts elevated.

## Status

The redesigned app builds and works from start to finish on a local database with demo data. It is ready to demonstrate. It is not ready for real customers until the items under "Before launch" are settled.

| Check | Result |
| --- | --- |
| `npm run typecheck` | Clean |
| `npm run test` | 262 passed |
| `npm run test:e2e` | 19 passed, run in Microsoft Edge because Playwright's own Chromium is not installed here |
| `npm run build` | Succeeds, with one harmless font warning |
| Screens checked | 1440, 820, 390 and 320 pixels wide |

**Not tested:** PostgreSQL and migrations `0006` and `0007`, real Stripe payments, real reminder emails, and Steve with a live AI provider. The browser tests use a stand-in AI server.

## What was built

| Area | Result |
| --- | --- |
| Header and footer | One header for every role. The footer has Terms & Privacy Policy, email and Contact on every page |
| Client | My Cases cards, then one case page: summary, strength, to-do list, key facts, file index, document viewer, timeline and events list |
| Attorney | My Clients, then a client's cases, then the case. Every case is also listed in Messages. Adds review requests on the case page, with Attorney Memo, Evidence Review and Drafting under More. Administrators see those as tabs |
| Admin | Admin Dashboard with name, company, email and role. Super administrator access with an audit log |
| Steve | One assistant for every role, with three levels of notice, one question at a time and handover to a person. Speaks up each time a case is opened, for ten seconds, and leaves a badge until his panel is opened. Sends PDF, Word, text, spreadsheet and calendar files, and files already on the case. Court papers are for attorneys and administrators only, and are marked as drafts |
| Sharing | A client asks from the case page (Share Case). An administrator or an attorney on the case approves it under More, People on this case, and only then is the attorney let in. Only active attorney accounts can be approved |
| AI model | Claude, through the Anthropic API. Attorneys and administrators can ask Steve for case law: he searches CourtListener and may only name opinions the search returned, each with a link |
| Messages | Between people only. For attorneys, alerts about deadlines, conflicts and cases with no client account are listed above the conversations. Clients see what waits for them there, such as questions to answer |
| Plans | $295, $395 and $495 with terms shown before any payment. Works through Stripe test mode when a key is set |
| Account | Settings open in a window over the current page. The address has its own fields and a list of states. GitHub sign-in removed from view, still available to people who already use it |
| Legal | One page. `/terms` and `/privacy` still lead there |
| Cookies | A notice in the corner asks once, with equal Accept and Decline buttons. Accepting lets the site remember the last way of signing in and the calendar view on that device. Declining removes both. Cookie Settings in the footer opens it again. No advertising or analytics cookies |
| Motion | One shared set of animations: content rises in as it is scrolled to, popups and panels ease in and out, and buttons, tabs and icons respond. Off for people who ask for less motion, on their device or in Account Settings |
| Writing | One set of writing rules for all AI output, and plain error messages |

Case Strength counts how many parts of a case have evidence. It gives no odds of winning.

## Screenshots

[Client dashboard](screens/client-dashboard.png) · [Client case](screens/client-case.png) · [on a tablet](screens/client-case-tablet.png) · [on a phone](screens/client-case-phone.png) · [Steve](screens/steve.png) · [Hire an Attorney](screens/hire-attorney.png) · [Attorney clients](screens/attorney-clients.png) · [Attorney case](screens/attorney-case.png) · [Admin](screens/admin-dashboard.png) · [Home](screens/home.png) · [Pricing](screens/pricing.png) · [Legal](screens/legal.png)

## Database

SQLite updates itself to version 14. PostgreSQL needs `0006_case_services.sql` and `0007_chat_attachments.sql` from `supabase/migrations`. These only add tables and columns, and nothing is removed.

If a development server was running on port 3000 during this work, it has already updated its local database.

## Files

- **New components:** `src/components/shell`, `steve`, `messages`, `counsel`, `settings/SettingsDialog`, `ui/Dialog`, `ui/AccountMenu`, and in `client`: `CaseJourney`, `CasePanels`, `CaseDetailsDialog`, `HireAttorneyDialog`.
- **New server code:** `src/lib/ai`, `assistant`, `billing`, `config`, `notify`, `auth/super-admin.ts`, `domain/account-services.ts`, and API routes for billing, messages, reminders, support, the timeline and review requests.
- **Removed:** the old client tabs, the attorney and admin preview pages, and the separate terms and privacy pages.
- **Full list:** `git status`. No packages were added.

The earlier interface is on the local branch `archive/ui-before-redesign-2026-12-27`.

## Before launch

**You need to provide**

- `SUPPORT_PHONE`. No number is shown until it is set.
- `SUPPORT_EMAIL`, if `hello@lawoffice.tech` is not the right inbox.
- Stripe test keys, then live keys. Live keys are refused unless `STRIPE_ALLOW_LIVE=true`.
- A mail service key and a daily schedule, if you want reminder emails.
- An AI provider key, and a check of Steve's answers with it.
- A test run of migrations `0006` and `0007` on a copy of the PostgreSQL database.
- The first super administrator, granted with `scripts/grant-super-admin.mjs`.

**Counsel needs to review**

- All text on the legal page, including its date and the GDPR section. No compliance is claimed.
- The engagement acknowledgement in Start a New Case, which is ticked by default as it was before.
- The plan descriptions, and where each service may be offered.

**You need to decide**

- What Premier Representation adds. The site says only that the scope is confirmed before payment.
- Who counts as eligible for the free Level 1 service, which is no longer advertised but still works.
- Whether to supply the Myra Gutierrez & Associates format. It was not in the project, so no template was made up.
- Whether to pursue legal research data or Clio. See [the recommendation](research-and-clio.md).
