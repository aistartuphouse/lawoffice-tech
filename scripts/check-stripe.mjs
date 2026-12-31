// Read-only check of the Stripe setup. Creates nothing and charges nothing.
// Usage: node --env-file=.env.local scripts/check-stripe.mjs
const key = process.env.STRIPE_SECRET_KEY?.trim();
if (!key) {
  console.log("NOT SET UP: STRIPE_SECRET_KEY is empty. Hire an Attorney records requests and charges nothing.");
  process.exit(1);
}
const test = /^(sk|rk)_test_/.test(key);
if (!test) {
  console.log("STOPPED: this is a live key. Use a test key here.");
  process.exit(1);
}
const res = await fetch("https://api.stripe.com/v1/account", { headers: { Authorization: `Bearer ${key}` } });
const account = await res.json();
if (!res.ok) {
  console.log(`FAILED: Stripe answered ${res.status} ${account.error?.code ?? account.error?.type ?? ""}`);
  process.exit(1);
}
const name = account.settings?.dashboard?.display_name || account.business_profile?.name || "(no name set)";
console.log(`Account: ${account.id}, ${name}, test mode.`);
const wanted = process.env.STRIPE_EXPECTED_ACCOUNT?.trim();
if (!wanted) console.log("Set STRIPE_EXPECTED_ACCOUNT to this id once you have confirmed it is the right account.");
else console.log(wanted === account.id ? "OK: this is the expected account." : `WRONG ACCOUNT: expected ${wanted}.`);
console.log(process.env.STRIPE_WEBHOOK_SECRET?.trim() ? "Webhook secret is set." : "MISSING: STRIPE_WEBHOOK_SECRET.");
process.exit(wanted && wanted !== account.id ? 1 : 0);
