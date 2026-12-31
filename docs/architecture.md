# Architecture and data flow

A Next.js 16 app with one database and one file store. Everything that matters is decided on the server.

| Part | Where | Notes |
| --- | --- | --- |
| Pages and screens | `src/app`, `src/components` | One case page, with parts shown by role |
| API | `src/app/api` | Every route checks who is asking, then which case |
| Database | `src/lib/domain/db.ts`, `db-client.ts` | SQLite on a laptop, PostgreSQL when `DATABASE_URL` or Cloud SQL is set |
| Files | `src/lib/domain/storage.ts` | Local folder, or Google Cloud Storage. Originals are never changed |
| AI | `src/lib/ai/claude.ts`, `gemini.ts`, `gateway.ts` | Claude. Gemini can be chosen for testing, only under `npm run dev` |
| Evidence checks | `src/lib/evidence/` | Compares saved and new wording with the files |
| Steve | `src/lib/assistant/`, `src/components/steve/` | Answers, asks, and offers actions |

## From upload to answer

1. A file arrives. Its fingerprint is stored and the original is kept unchanged.
2. Claude reads a working copy, page by page. The page text is saved.
3. Claude suggests facts, dates and points. Each one must quote a page.
4. The quotation is looked up in that page's text. A quotation that isn't there is marked unmatched.
5. When anyone opens the case, `groundWorkspace` compares titles, dates, quotations, amounts, notices and deadlines with the record again.
6. Wording the record doesn't support is withheld from everyone and listed for counsel under Evidence Review. Counsel can remove it for good, and the old wording stays in the case history.
7. `getMatterWorkspaceForUser` then removes whatever the person asking may not see. This happens on the server.

Steve's answers, summaries, PDFs and drafts go through the same check before they are saved or shown.

### What the labels mean

| Label | Meaning |
| --- | --- |
| Verified | The passage was found on the page, and counsel approved it if review was needed |
| Client's statement | Someone said it. No file shows it yet |
| Inference | Drawn from the files, not stated in them |
| Conflict | Two sources disagree. Both are shown |
| Unknown | Nothing in the record. Steve asks for it |

Dates keep the precision they came with. "Early 2004" stays "early 2004" and never becomes a day.

### When evidence changes

Replacing or deleting a file changes the case's **source version** (`src/lib/domain/source-version.ts`). Facts, drafts, verified documents, saved PDFs and outcome assessments that relied on the old one are marked out of date.

## Saved summaries

`src/lib/export/artifacts.ts` keeps one summary and one PDF for each case and audience, with the source version it was made from. If nothing changed, the saved copy is returned without calling Claude. Two people asking at once share one job.

## When Claude isn't available

Nothing is sent anywhere else. New files stay safe and marked as waiting to be read. Steve answers from built-in rules, and drafts use a standard template that says so on the page. Administrators see the reason under **Admin Tools → Pilot Telemetry → Connections**.

## Requests for evidence

Each request names the record, the period, who likely has it and the point it would help settle. Clients are asked only for records they already have. Subpoenas and other formal requests go to counsel.

A request completes by itself when a readable file of the right kind covers the whole period (`src/lib/client/requests.ts`). It opens again if that file is deleted. Counsel can accept a file the check doesn't recognize.

## A forgotten password

`src/lib/auth/password-reset.ts` emails a link that works once, for an hour. Only its hash is kept, the token sits after a `#` so it never reaches a server log, and using it signs out every device. The page answers the same way whether or not an email has an account. Until outgoing mail and `NEXT_PUBLIC_APP_URL` are set, it sends people to the Contact form instead. A forgotten email address is only ever handled by a person, because showing it would tell a stranger who has an account.

## What the client answers

Every answer is kept word for word (`client_statements`) and is unverified: nobody has checked it against a file. `src/lib/evidence/client-answers.ts` collects them, and Steve gets them in two places, marked as unverified:

- **Chat.** He uses any answer that bears on the question, and says it is unverified.
- **Suggestions.** They are worked out again about 20 seconds after the last answer, and after each analysis (`src/lib/pipeline/suggestions.ts`). Each time is one more request to Claude.

Answers are left out of the file analysis and the likelihood estimate on purpose. The estimate rests on that analysis, so an answer there would move the number without any proof.

## Urgent

A date is **urgent** only while it is open, confirmed by the legal team and due within 7 days. It is **past due** only under the same rule. Dates read from a file, or reported by a client, are shown as dates to check. The rule is in `src/lib/domain/urgency.ts`.

## Outside services

| Service | Used for | Without it |
| --- | --- | --- |
| Anthropic | Reading files, answers, drafts | See above |
| Stripe | Monthly plans | Choosing a plan sends a request and charges nothing |
| Resend | Contact form, notes to the team, reminders | Messages are saved in the app and marked "not sent" |
| Google Cloud Storage, Cloud SQL | Files and data in production | Local folder and SQLite |
| CourtListener | Published opinions, for counsel | Steve can't search opinions. Check its [license terms](research/court-records-2026-12-30.md#licensing-matters-more-than-price) before production |
