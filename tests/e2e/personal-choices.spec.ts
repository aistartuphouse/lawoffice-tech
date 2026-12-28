import crypto from "node:crypto";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test, type Browser, type Page } from "@playwright/test";

const PREFIX = "e2e-choice-";
const PASSWORD = "SecurePass123!";

/** Two clients who share a pair of cases, so one person's choices could show up for the other. */
function seed() {
  const db = new DatabaseSync(path.resolve("./data-e2e/e2e.db"));
  db.exec("PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON");
  const now = new Date().toISOString();
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = `${salt}:${crypto.scryptSync(PASSWORD, salt, 64).toString("hex")}`;
  const addUser = db.prepare(
    `INSERT INTO users (id, email, full_name, role, password_hash, created_at, last_login_at)
     VALUES (?, ?, ?, 'client', '${hash}', ?, ?)`
  );
  try {
    db.exec(`DELETE FROM matters WHERE id LIKE '${PREFIX}%'`);
    db.exec(`DELETE FROM users WHERE id LIKE '${PREFIX}%'`);
    addUser.run(`${PREFIX}one`, "choice-one@example.com", "June Park", now, now);
    addUser.run(`${PREFIX}two`, "choice-two@example.com", "Sam Reyes", now, now);
    const updated = { "Park v. Alder": "2026-12-20T10:00:00.000Z", "Park v. Birch": "2026-12-10T10:00:00.000Z" };
    Object.entries(updated).forEach(([title, at], i) => {
      const id = `${PREFIX}matter-${i}`;
      db.prepare(
        `INSERT INTO matters (id, title, client_name, client_email, opposing_party, jurisdiction, dispute_type,
           client_summary, stage, urgency, conflict_status, engagement_acknowledged, owner_user_id, created_at, updated_at)
         VALUES (?, ?, 'June Park', 'choice-one@example.com', 'Alder', 'Texas', 'Contract Dispute',
           '', 'attorney_review', 'normal', 'clear', 1, ?, ?, ?)`
      ).run(id, title, `${PREFIX}one`, at, at);
      db.prepare("INSERT INTO matter_access VALUES (?, ?, 'viewer', ?)").run(id, `${PREFIX}two`, now);
    });
  } finally {
    db.close();
  }
}

async function signIn(browser: Browser, who: string): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    baseURL: "http://127.0.0.1:3100",
  });
  const page = await context.newPage();
  await page.goto("/login", { waitUntil: "networkidle" });
  await page.locator("#auth-email").fill(`choice-${who}@example.com`);
  await page.locator("#auth-password").fill(PASSWORD);
  await page.getByRole("button", { name: /Sign In to My Account/i }).click();
  await page.waitForURL(/portal/);
  await expect(page.getByTestId("case-card")).toHaveCount(2);
  return page;
}

test.beforeAll(async ({ playwright }) => {
  // The first request creates the tables.
  const api = await playwright.request.newContext();
  await api.get("http://127.0.0.1:3100/portal");
  await api.dispose();
  seed();
});

test("a theme, a pinned case and a folder color stay with one person, on every device", async ({ browser }) => {
  const page = await signIn(browser, "one");
  const shell = page.locator(".lot-shell");
  const first = page.getByTestId("case-card").first();
  await expect(shell).toHaveClass(/lot-look-midnight/);
  await expect(first).toContainText("Park v. Alder");

  await page.getByRole("button", { name: "Options for Park v. Birch" }).click();
  await page.getByRole("menuitem", { name: /^Pin/ }).click();
  await expect(first).toContainText("Park v. Birch");
  await page.getByRole("button", { name: "Options for Park v. Birch" }).click();
  await page.getByRole("menuitemradio", { name: "Teal" }).click();

  await page.getByTestId("account-portal-trigger").click();
  await page.getByRole("menuitem", { name: "Account Settings" }).click();
  const settings = page.getByRole("dialog", { name: "Account Settings" });
  await settings.getByRole("radio", { name: "Light" }).check();
  await expect(shell).toHaveClass(/lot-look-light/);
  await settings.getByRole("radio", { name: "Compact" }).check();
  await settings.getByRole("checkbox", { name: /Keep Steve quiet/ }).check();
  await expect(settings.getByText("Saved. Your choices follow your account.")).toBeVisible();

  // Another browser, same account.
  const elsewhere = await signIn(browser, "one");
  await expect(elsewhere.locator(".lot-shell")).toHaveClass(/lot-look-light/);
  await expect(elsewhere.locator(".lot-shell")).toHaveClass(/lot-compact/);
  await expect(elsewhere.getByTestId("case-card").first()).toContainText("Park v. Birch");
  await elsewhere.getByRole("button", { name: "Options for Park v. Birch" }).click();
  await expect(elsewhere.getByRole("menuitemradio", { name: "Teal" })).toHaveAttribute("aria-checked", "true");

  // Someone else on the same cases sees none of it.
  const other = await signIn(browser, "two");
  await expect(other.locator(".lot-shell")).toHaveClass(/lot-look-midnight/);
  await expect(other.getByTestId("case-card").first()).toContainText("Park v. Alder");
  await other.getByRole("button", { name: "Options for Park v. Birch" }).click();
  await expect(other.getByRole("menuitemradio", { name: "Teal" })).toHaveAttribute("aria-checked", "false");
});
