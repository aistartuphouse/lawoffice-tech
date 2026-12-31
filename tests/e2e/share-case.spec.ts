import crypto from "node:crypto";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test, type Browser, type Page } from "@playwright/test";

const PREFIX = "e2e-share-";
const CASE = `${PREFIX}matter`;
const PASSWORD = "SecurePass123!";

/** A client whose case has one attorney, an administrator, and an attorney who isn't on it. */
function seed() {
  const db = new DatabaseSync(path.resolve("./data-e2e/e2e.db"));
  db.exec("PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON");
  const now = new Date().toISOString();
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = `${salt}:${crypto.scryptSync(PASSWORD, salt, 64).toString("hex")}`;
  const addUser = db.prepare(
    `INSERT INTO users (id, email, full_name, role, password_hash, created_at, last_login_at)
     VALUES (?, ?, ?, ?, '${hash}', ?, ?)`
  );
  try {
    // The whole suite signs in more often than one network may in ten minutes.
    db.exec("DELETE FROM auth_rate_limits");
    db.exec(`DELETE FROM assistant_state WHERE matter_id LIKE '${PREFIX}%'`);
    db.exec(`DELETE FROM matters WHERE id LIKE '${PREFIX}%'`);
    db.exec(`DELETE FROM users WHERE id LIKE '${PREFIX}%'`);
    addUser.run(`${PREFIX}client`, "share-client@example.com", "Nora Hale", "client", now, now);
    addUser.run(`${PREFIX}counsel`, "share-counsel@example.com", "Owen Pratt", "attorney", now, now);
    addUser.run(`${PREFIX}admin`, "share-admin@example.com", "Iris Cole", "admin", now, now);
    addUser.run(`${PREFIX}outside`, "share-outside@example.com", "Theo Banks", "attorney", now, now);
    db.prepare(
      `INSERT INTO matters (id, title, client_name, client_email, opposing_party, jurisdiction, dispute_type,
         client_summary, stage, urgency, conflict_status, engagement_acknowledged, owner_user_id, created_at, updated_at)
       VALUES (?, 'Hale v. Ashford', 'Nora Hale', 'share-client@example.com', 'Ashford', 'Texas', 'Contract Dispute',
         '', 'attorney_review', 'normal', 'clear', 1, ?, ?, ?)`
    ).run(CASE, `${PREFIX}counsel`, now, now);
    db.prepare("INSERT INTO matter_access VALUES (?, ?, 'viewer', ?)").run(CASE, `${PREFIX}client`, now);
  } finally {
    db.close();
  }
}

async function signIn(browser: Browser, who: string, width = 1440, height = 900): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height }, baseURL: "http://127.0.0.1:3100" });
  const page = await context.newPage();
  await page.goto("/login", { waitUntil: "networkidle" });
  await page.locator("#auth-email").fill(`share-${who}@example.com`);
  await page.locator("#auth-password").fill(PASSWORD);
  await page.getByRole("button", { name: /Sign In to My Account/i }).click();
  await page.waitForURL(/portal|admin/);
  return page;
}

/** Pictures for looking at by hand, taken once things have stopped moving. */
async function shot(page: Page, name: string) {
  if (!process.env.SHARE_SHOTS) return;
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(process.env.SHARE_SHOTS, `${name}.png`) });
}
const noSideScroll = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  ).toBe(0);

test.beforeAll(async ({ playwright }) => {
  // The first request creates the tables.
  const api = await playwright.request.newContext();
  await api.get("http://127.0.0.1:3100/portal");
  await api.dispose();
  seed();
});

test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close()));
});

test("a client asks to share a case and the attorney gets in only after approval", async ({ browser }) => {
  test.setTimeout(90_000);
  const client = await signIn(browser, "client", 390, 844);
  await client.goto(`/portal?matter=${CASE}`);
  await client.getByRole("button", { name: "Share Case" }).click();
  const ask = client.getByRole("dialog", { name: "Share with an attorney" });
  for (const email of ["share-outside@example.com", "nobody@example.com"]) {
    await ask.getByLabel("Attorney's email address").fill(email);
    await ask.getByLabel(/Why do you want to share it/).fill("I would like a second opinion.");
    await ask.getByRole("button", { name: "Send request" }).click();
    await expect(ask.getByRole("listitem").filter({ hasText: email })).toContainText("Waiting for approval");
  }
  await expect(ask.getByText("Your request was sent to your legal team.")).toBeVisible();
  await noSideScroll(client);
  await shot(client, "client-phone");
  await ask.getByRole("button", { name: "Take back the request for nobody@example.com" }).click();
  await expect(ask.getByRole("listitem").filter({ hasText: "nobody@example.com" })).toContainText("Taken back");

  const outside = await signIn(browser, "outside");
  expect((await outside.request.get(`/api/matters/${CASE}`)).status()).toBe(403);

  // An administrator hears about it even without being part of the case.
  const admin = await signIn(browser, "admin");
  await admin.getByRole("button", { name: /^Messages/ }).click();
  await expect(admin.getByText("Nora Hale asks to share it with share-outside@example.com.")).toBeVisible();
  await shot(admin, "admin-alert");
  await admin.getByRole("button", { name: /Request to share a case/ }).click();
  const people = admin.getByRole("dialog", { name: "People on this case" });
  await expect(people.getByText("Theo Banks")).toBeVisible();
  await expect(people.getByText("I would like a second opinion.")).toBeVisible();
  await shot(admin, "admin-window");
  await admin.setViewportSize({ width: 390, height: 844 });
  await noSideScroll(admin);
  await shot(admin, "admin-window-phone");
  await people.getByRole("button", { name: "Approve" }).click();
  await expect(people.getByText("Waiting for your approval")).toHaveCount(0);
  await expect(people.getByText("Theo Banks")).toBeVisible();

  expect((await outside.request.get(`/api/matters/${CASE}`)).status()).toBe(200);

  await client.reload();
  await expect(client.getByRole("heading", { name: "Hale v. Ashford", level: 1 })).toBeVisible();
  await client.getByRole("button", { name: /^Messages/ }).click();
  // On a case, its own conversation opens first. The arrow says there is something new behind it.
  const back = client.getByRole("button", { name: /^All messages, \d+ new$/ });
  await expect(back.locator(".cp-unread")).toBeVisible();
  await back.click();
  await expect(client.getByRole("heading", { name: "Alerts" }).locator(".cp-unread")).toBeVisible();
  await expect(client.getByRole("button", { name: /Your case was shared/ }).locator(".cp-unread")).toBeVisible();
  await expect(client.getByText("share-outside@example.com can now open it.")).toBeVisible();
  await shot(client, "client-alert");
  await client.getByRole("button", { name: /Your case was shared/ }).click();
  await expect(client.getByRole("dialog", { name: "Share with an attorney" })).toContainText("Approved");
});

/** Something the legal team has to do on the case. */
function addTask() {
  const db = new DatabaseSync(path.resolve("./data-e2e/e2e.db"));
  db.exec("PRAGMA busy_timeout = 5000");
  const now = new Date().toISOString();
  try {
    db.prepare(
      `INSERT INTO work_items (id, matter_id, kind, title, detail, status, created_at, updated_at)
       VALUES (?, ?, 'review_client_responses', 'Review the client''s answers', '', 'awaiting_attorney', ?, ?)`
    ).run(`${PREFIX}task`, CASE, now, now);
  } finally {
    db.close();
  }
}

test("Steve speaks up only when something needs doing, and stays until he is dismissed", async ({ browser }) => {
  test.setTimeout(90_000);
  const page = await signIn(browser, "counsel");
  const prompt = page.getByTestId("steve-prompt");
  const steve = page.getByTestId("open-steve");
  // Nothing to do on this case, so he has nothing to say.
  const looked = page.waitForResponse((r) => r.url().endsWith(`/api/matters/${CASE}/assistant`));
  await page.goto(`/portal?matter=${CASE}`);
  await looked;
  await page.waitForTimeout(1_000);
  await expect(prompt).toHaveCount(0);
  await expect(steve).toHaveAccessibleName("Ask Steve");

  addTask();
  await page.reload();
  await expect(prompt).toContainText("Review the client's answers");
  await expect(steve).toHaveAccessibleName("Ask Steve, 1 waiting");
  await shot(page, "steve-prompt");
  // It used to leave by itself after ten seconds.
  await page.mouse.move(5, 5);
  await page.waitForTimeout(11_000);
  await expect(prompt).toBeVisible();
  await expect(steve).toHaveAccessibleName("Ask Steve, 1 waiting");

  // Opening him is reading it, and what he said is there.
  await steve.click();
  await expect(page.getByTestId("steve-panel").getByRole("list", { name: "From Steve" })).toBeVisible();
  // With something to read, he doesn't introduce himself as well.
  await page.waitForTimeout(500);
  await expect(page.getByTestId("steve-greeting")).toHaveCount(0);
  await shot(page, "steve-panel");
  await page.getByRole("button", { name: "Close Steve" }).click();
  await expect(steve).toHaveAccessibleName("Ask Steve");
  await expect(prompt).toHaveCount(0);

  // The next visit starts with a prompt again, and closing it leaves no badge.
  // Going back to the list isn't signing in, so he says nothing there.
  await page.getByRole("main").getByRole("link", { name: "My Cases" }).click();
  await expect(page.getByRole("banner").getByText("Hale v. Ashford")).toHaveCount(0);
  await page.waitForTimeout(1_000);
  await expect(prompt).toHaveCount(0);
  await page.goBack();
  await expect(prompt).toBeVisible();
  await prompt.getByRole("button", { name: "Dismiss" }).click();
  await expect(prompt).toHaveCount(0);
  await expect(steve).toHaveAccessibleName("Ask Steve");

  // It still isn't done, so he brings it up at the next visit and the next sign-in.
  await page.reload();
  await expect(prompt).toContainText("Review the client's answers");
  const later = await signIn(browser, "counsel");
  await expect(later.getByTestId("steve-prompt")).toContainText("Review the client's answers");
  // Reloading isn't dismissing it. Once dismissed, it is over for this sign-in.
  await later.reload();
  await later.getByTestId("steve-prompt").getByRole("button", { name: "Dismiss" }).click();
  await later.reload();
  await expect(later.getByTestId("open-steve")).toBeVisible();
  await later.waitForTimeout(1_000);
  await expect(later.getByTestId("steve-prompt")).toHaveCount(0);
  await later.context().close();
  // Anywhere on the box opens it, not only the button.
  await prompt.click({ position: { x: 12, y: 90 } });
  await expect(prompt).toHaveCount(0);

  // With something to read, he answers from it.
  const upload = await page.request.post(`/api/matters/${CASE}/upload`, {
    multipart: {
      files: {
        name: "note.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("Agreement signed 2026-01-10. Payment is due in 30 days."),
      },
    },
  });
  expect(upload.ok()).toBe(true);
  await page.reload();
  await steve.click();
  const panel = page.getByTestId("steve-panel");
  await panel.getByLabel("Ask Steve a question").fill("Give me a short summary of this case.");
  await panel.getByRole("button", { name: "Send", exact: true }).click();
  await expect(panel.getByText("Give me a short summary of this case.")).toHaveCount(1);
  await expect(panel.getByRole("article")).toHaveCount(2, { timeout: 15_000 });
  await shot(page, "steve-answer");
});
