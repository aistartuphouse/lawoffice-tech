# Setting up, updating and undoing

Settings are listed in the [README](../README.md#environment-variables) and `.env.example`. Never commit `.env.local`.

## Before launch

- [ ] Make one person owner: `node scripts/grant-super-admin.mjs`
- [ ] Check Claude: `node --env-file=.env.local scripts/check-ai-access.mjs`. It costs nothing, and doesn't show whether there is credit
- [ ] Confirm the Anthropic account allows **30-day data retention**, which `claude-opus-5-6` needs. If the firm requires zero retention, use `claude-opus-5-5`
- [ ] Set a spending limit in the Claude Console
- [ ] Set up email with a sender on your own domain, then turn on `OUTBOUND_MAIL_ENABLED`
- [ ] Set up [Stripe in test mode](stripe.md)
- [ ] Set `AI_PROVIDER=anthropic`. A built app refuses Gemini and answers from built-in rules instead
- [ ] Give each staff member a duty. Without one, they count as paralegals
- [ ] Have at least two people who can review documents
- [ ] Set up database backups, and restore one to prove it works

A claude.ai plan is billed separately from the API. Max, Ultra and Team plans include some monthly API credits that have to be claimed on claude.ai. Whether this account has any wasn't checked.

## Updating

This version changes the database from schema 15 to **18** (`0008_evidence_and_review.sql` and `0009_levels_and_password_reset.sql` in `supabase/migrations`). It adds tables, columns and indexes. It deletes and rewrites nothing.

1. **Back up** the database and the file store.
2. On PostgreSQL, check for duplicate open requests, because one new index doesn't allow them:
   ```sql
   SELECT matter_id, ref_id, COUNT(*) FROM work_items
   WHERE kind = 'document_request' AND status <> 'completed'
   GROUP BY matter_id, ref_id HAVING COUNT(*) > 1;
   ```
   It should return nothing. If it returns rows, complete the extra ones first.
3. Run `0008_evidence_and_review.sql`, then `0009_levels_and_password_reset.sql`. The app also makes the same changes the first time it starts.
4. Deploy to a preview and sign in as each role.
5. Deploy to production.

SQLite updates itself on first start. Copy `data/` first.

This was tested on SQLite. **It hasn't been run on a real PostgreSQL server.** Do that on a copy before production.

### What people will notice

- Documents marked ready before now show as not verified, since nobody recorded who checked them.
- Dates that no attorney has confirmed are no longer called urgent.
- Some old wording disappears from cases until counsel looks at it under Evidence Review.
- Attorneys land on My Cases instead of My Clients. It looks like the client's page, with a search. What is waiting is in Messages.
- Every client with evidence on file sees an estimated likelihood of success. **The firm should approve that before launch.**

## Undoing

Go back to the earlier version of the app. The added columns and tables can stay, as the older version ignores them. Three things to know first:

| If you go back | Then |
| --- | --- |
| Deleted files | The older version doesn't know about them and **shows them again** |
| Support and billing staff | The older version lets staff open cases they have access to. Deactivate those accounts first |
| New plan ids | The older version doesn't know `guided`, `attorney_assistance` or `full_representation`. Run `SELECT plan_id, COUNT(*) FROM subscriptions GROUP BY plan_id;` first. If anyone is on one of them, keep `src/lib/billing/plans.ts` from this version |

If you must remove the changes, restore the backup from step 1. Work done since then is lost.

## Tests

| Command | What it does | Needs |
| --- | --- | --- |
| `npm run typecheck` | Checks types, without a saved cache. The cache used to hide real errors | Nothing |
| `npm test` | Unit and API tests | Nothing. Uses temporary databases |
| `npm run build` | Builds for production | Nothing |
| `npm run test:e2e` | Clicks through the app in a browser | A build first, and a browser |

For the browser tests, either run `npx playwright install chromium`, or use the Edge that comes with Windows:

```powershell
$env:E2E_BROWSER = "msedge"; npm run test:e2e
```

They use `data-e2e/`, a pretend Claude server and made-up people. Mail and Stripe are switched off, whatever is in `.env.local`.

## Comparing AI models

Change these in `.env.local`, then restart `npm run dev`:

| To test | Set |
| --- | --- |
| Another Claude model | `AI_PROVIDER=anthropic` and `ANTHROPIC_MODEL`, such as `claude-sonnet-5-6` |
| Gemini | `AI_PROVIDER=gemini`, `GEMINI_API_KEY` and `GEMINI_MODEL` |
| No AI | `AI_PROVIDER=deterministic` |

- `node --env-file=.env.local scripts/check-ai-access.mjs` checks the key and model for free.
- Admin Tools → Pilot Telemetry → Connections shows which model is in use.
- Files that were already read keep their old results. Use Re-Run AI on the case to read them with the new model.
- **Use made-up files with Gemini.** On its [free tier](https://ai.google.dev/gemini-api/terms), Google may use what is sent to improve its products, and people may read it.
- The app never switches between them by itself. If the chosen one fails, no other is tried.

## When something is wrong

| Problem | Look here |
| --- | --- |
| Files stay "Pending" | Admin Tools → Pilot Telemetry → Connections. Then use Re-Run AI on the case |
| "The Anthropic account has no usable credit" in the log | Billing in the Claude Console |
| Someone paid and has no plan | Admin Tools → Purchases → Check plans against Stripe |
| An email didn't arrive | `outbound_mail` has the result of each attempt |
| A document can't be verified | The reason is shown on the document: a gap, a missing source, or you edited it |
| Someone can't open a case | All Cases → Manage access. Support and billing staff never can |

Logs hold error types and ids. They don't hold case text, questions, answers or keys.
