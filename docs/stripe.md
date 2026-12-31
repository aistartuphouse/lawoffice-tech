# Payments with Stripe

**Not connected yet.** `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` are empty, so nothing here has run against Stripe itself. The code is tested with stand-ins only.

## Turn on test mode

You need access to the Real AI Dynamics Stripe account. Do this yourself, and don't send keys by chat or email.

1. In Stripe, switch to **test mode** and copy the secret key, which starts with `sk_test_`.
2. Put it in `.env.local` as `STRIPE_SECRET_KEY`.
3. Check which account it belongs to:
   ```powershell
   node --env-file=.env.local scripts/check-stripe.mjs
   ```
4. If the account is right, copy its `acct_...` id into `STRIPE_EXPECTED_ACCOUNT` and run the check again.
5. In the Stripe webhook settings, add `https://<your site>/api/billing/webhook` with these events: `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`, `invoice.payment_action_required`.
6. Copy the signing secret into `STRIPE_WEBHOOK_SECRET`.
7. Turn on the customer portal in Stripe, with cancelling allowed.
8. Try each of these with Stripe's test cards: buy a plan, switch plans, cancel, a card that is declined, and a renewal that fails.

Live keys are refused until `STRIPE_ALLOW_LIVE=true`. Don't set it until the wording, taxes and refunds are approved.

## How it works

- **Prices come from the server** (`src/lib/billing/plans.ts`). A price sent by the browser is ignored.
- **Card details never reach this app.** Checkout and the portal are Stripe's own pages.
- **A plan turns on only from a signed webhook**, not from returning to the site.
- **Repeats are harmless.** An event is recorded only after everything it changes is saved, so a failed one is tried again and a finished one is skipped. Older news can't overwrite newer.
- **A failed payment** keeps access while Stripe retries, and says so. Access ends when Stripe ends the plan.
- **Cancelling** keeps access until the end of the paid month.
- **If news was missed**, use **Admin Tools → Purchases → Check plans against Stripe**. It reads from Stripe and changes nothing there.

An active attorney plan never gives anyone an attorney by itself. An attorney still has to accept the case.

## Moving to an account of its own

Stripe subscriptions don't move between accounts by changing a key.

1. Create the new account and finish Stripe's checks.
2. Set it up in test mode with the steps above.
3. Choose a date. New customers use the new account from then on.
4. Ask Stripe support about copying customers and cards. Subscriptions are created again in the new account, starting when the paid period ends, so nobody pays twice.
5. Keep the old account's key until its last plan has ended.

**To undo:** put the old key, webhook secret and expected account back.
