# From draft to filed

Four separate steps, by at least two people. Each names a person, a time and a version.

| Step | Who | What it means |
| --- | --- | --- |
| **1. Prepared** | Attorney or paralegal, with Steve | A draft exists. Nobody has checked it |
| **2. Human-verified** | A paralegal, reviewer or attorney who didn't write or edit it | They opened every source and confirmed files, citations, case law and Steve's wording |
| **3. Approved** | An attorney who didn't verify it | The document is ready. If it was marked to share, the client can now read it |
| **4. Filed or sent** | An attorney | A record of what was done outside the app: where and when. **The app files nothing** |

## Rules

- **Verifying needs every source checked.** It is refused while there are gaps marked "to be verified" or sources that are missing. A statement without a source needs a written note.
- **Any change starts over.** New wording or a changed title makes a new version. Older versions are kept.
- **A changed source starts over too.** If a cited file is replaced, deleted or no longer matches, the document shows "A source changed, verify again".
- **You act on the version you read.** If someone saved in the meantime, the step is refused and you are asked to open it again.
- **Returned for correction** needs a reason, and opens one task that closes when the draft is corrected.
- **Administrators can't verify or approve.** Managing accounts doesn't show legal training.
- **Filed documents can't be edited or deleted.**

An attorney who prepared a draft may approve it after someone else has verified it. If the firm wants a different attorney to approve, change the check in `src/app/api/matters/[id]/drafts/[draftId]/review/route.ts`.

**Working alone?** A firm with one person can't finish step 2, on purpose. Add a paralegal or reviewer first.

## One case at a time

Messages lists what is waiting as alerts, grouped by case with the most pressing case first: dates, conflicts, red flags, client requests, uploads and documents to review. The number on the Messages button counts the ones you haven't seen.

Code: `src/lib/drafting/review-steps.ts`, `src/lib/drafting/review.ts`, `src/components/counsel/DraftReviewPanel.tsx`.
