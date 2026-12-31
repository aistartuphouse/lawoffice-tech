import crypto from "node:crypto";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "@playwright/test";

const PREFIX = "e2e-roster-";
const ATTORNEY_EMAIL = "roster@example.com";
const PASSWORD = "SecurePass123!";

/** An attorney with 12 clients, two of them with the same name. */
function seedRoster() {
  const db = new DatabaseSync(path.resolve("./data-e2e/e2e.db"));
  db.exec("PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON");
  const now = new Date().toISOString();
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = `${salt}:${crypto.scryptSync(PASSWORD, salt, 64).toString("hex")}`;
  const addUser = db.prepare(
    `INSERT INTO users (id, email, full_name, role, password_hash, created_at, last_login_at)
     VALUES (?, ?, ?, ?, '${hash}', '2024-03-12T18:00:00.000Z', ?)`
  );
  const addMatter = db.prepare(
    `INSERT INTO matters (id, title, client_name, client_email, opposing_party, jurisdiction, dispute_type,
       client_summary, stage, urgency, conflict_status, engagement_acknowledged, owner_user_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'Ashford', ?, ?, '', 'attorney_review', ?, 'clear', 1, ?, ?, ?)`
  );
  const share = db.prepare("INSERT INTO matter_access VALUES (?, ?, 'viewer', ?)");
  try {
    db.exec(`DELETE FROM matters WHERE owner_user_id LIKE '${PREFIX}%'`);
    db.exec(`DELETE FROM users WHERE id LIKE '${PREFIX}%'`);
    const attorneyId = `${PREFIX}attorney`;
    addUser.run(attorneyId, ATTORNEY_EMAIL, "Erin Moss", "attorney", now);
    for (let i = 1; i <= 12; i++) {
      const name = i >= 11 ? "Maya Reed" : `Client ${String(i).padStart(2, "0")}`;
      const id = `${PREFIX}client-${i}`;
      addUser.run(id, `client${i}@example.com`, name, "client", i === 12 ? null : now);
      const cases = i === 11 ? 3 : 1;
      for (let c = 1; c <= cases; c++) {
        const matterId = `${PREFIX}matter-${i}-${c}`;
        addMatter.run(
          matterId, `${name} case ${c}`, name, `client${i}@example.com`,
          c === 2 ? "Ohio" : "Texas", c === 3 ? "Real Estate" : "Contract Dispute",
          i === 1 ? "critical_deadline" : "normal", attorneyId, now, now
        );
        share.run(matterId, id, now);
      }
    }
    addMatter.run(`${PREFIX}matter-loose`, "Unshared case", "Someone New", "new@example.com", "Texas", "Contract Dispute", "normal", attorneyId, now, now);

    // Another attorney's client and case.
    const rivalId = `${PREFIX}rival`;
    addUser.run(rivalId, "rival@example.com", "Ben Cole", "attorney", now);
    addUser.run(`${PREFIX}secret-client`, "secret@example.com", "Secret Client", "client", now);
    addMatter.run(`${PREFIX}secret-matter`, "Secret matter", "Secret Client", "secret@example.com", "Texas", "Contract Dispute", "normal", rivalId, now, now);
    share.run(`${PREFIX}secret-matter`, `${PREFIX}secret-client`, now);
  } finally {
    db.close();
  }
}

// Both tests use the same seeded attorney.
test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ playwright }) => {
  // The first request creates the tables.
  const api = await playwright.request.newContext();
  await api.get("http://127.0.0.1:3100/portal");
  await api.dispose();
  seedRoster();
});

test("attorney finds a client, opens their case, and comes back to the same place", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/login", { waitUntil: "networkidle" });
  await page.locator("#auth-email").fill(ATTORNEY_EMAIL);
  await page.locator("#auth-password").fill(PASSWORD);
  await page.getByRole("button", { name: /Sign In to My Account/i }).click();

  // Home looks like the client's, with a search and nothing else to filter by.
  await expect(page.getByRole("heading", { name: "My Cases" })).toBeVisible();
  await expect(page.getByText("1–8 of 15 cases")).toBeVisible();
  await expect(page.getByTestId("case-card")).toHaveCount(8);
  await expect(page.getByRole("heading", { name: /cases? needs? you/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(All|To review|Waiting for client|Accepted)/ })).toHaveCount(0);
  const cases = page.getByRole("searchbox", { name: "Search by case, client or docket number" });
  await cases.fill("maya reed case 3");
  await expect(page.getByTestId("case-card")).toHaveCount(1);
  await expect(page.getByTestId("case-card").getByText("Maya Reed", { exact: true })).toBeVisible();
  await cases.fill("nothing like this");
  await page.getByRole("button", { name: "Show all cases" }).click();
  await page.getByRole("button", { name: "Page 2" }).click();
  await expect(page.getByText("9–15 of 15 cases")).toBeVisible();
  await expect(page.getByText(/Last login|Registered/)).toHaveCount(0);

  // One row per account, eight to a page.
  await page.getByRole("main").getByRole("link", { name: "My Clients" }).click();
  await expect(page.getByRole("heading", { name: "My Clients" })).toBeVisible();
  await expect(page.getByText("1–8 of 12 clients")).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(8);
  // Alerts wait in Messages and are counted on its button until they are seen.
  await page.getByRole("button", { name: /^Messages, \d+ unread$/ }).click();
  const messages = page.getByRole("dialog", { name: "Messages" });
  await expect(messages.getByRole("button", { name: /^New: No client account yet Unshared case/ })).toBeVisible();
  await messages.getByRole("button", { name: "Close messages" }).click();
  await expect(page.getByRole("button", { name: "Messages", exact: true })).toBeVisible();

  // Search reaches the second page.
  const search = page.getByRole("searchbox", { name: "Search by name or email" });
  await search.fill("maya REED");
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await page.getByRole("button", { name: "Clear search" }).click();

  await page.getByRole("button", { name: "Page 2" }).click();
  await expect(page.getByText("9–12 of 12 clients")).toBeVisible();
  await page.locator("tbody tr").filter({ hasText: "client11@example.com" }).getByRole("link").click();

  // Client information and cases.
  await expect(page).toHaveURL(/client=e2e-roster-client-11/);
  await expect(page.getByRole("heading", { name: "Maya Reed" })).toBeVisible();
  await expect(page.getByText("Active", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Mar 12, 2024")).toHaveCount(0);
  await expect(page.getByText("1–3 of 3 cases")).toBeVisible();

  await page.getByRole("link", { name: "View case: Maya Reed case 3" }).click();
  await expect(page).toHaveURL(/matter=e2e-roster-matter-11-3/);
  await expect(page.getByRole("heading", { name: "Maya Reed case 3", level: 1 })).toBeVisible();

  // Browser back twice: the client, then the second page of the list.
  await page.goBack();
  await expect(page.getByText("1–3 of 3 cases")).toBeVisible();
  await page.goBack();
  await expect(page.getByText("9–12 of 12 clients")).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("heading", { name: "Maya Reed" })).toBeVisible();
  await page.getByRole("link", { name: "Back to My Clients" }).click();
  await expect(page.getByText("9–12 of 12 clients")).toBeVisible();

  // Every case is in Messages, so one without a client can still be opened, and deleted.
  await expect(page.getByRole("button", { name: "Case Queues" })).toHaveCount(0);
  await page.getByRole("button", { name: "Messages", exact: true }).click();
  await messages.locator(".ms-threads").getByRole("button", { name: /^Unshared case/ }).click();
  const conversation = page.getByRole("dialog", { name: "Unshared case" });
  await conversation.getByRole("button", { name: "Open case" }).click();
  await expect(conversation).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Unshared case", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Attorney Tools", exact: true }).click();
  await page.getByRole("menuitem", { name: "Delete case" }).click();
  const confirm = page.getByRole("alertdialog");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("heading", { name: "Unshared case", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Attorney Tools", exact: true }).click();
  await page.getByRole("menuitem", { name: "Delete case" }).click();
  await confirm.getByRole("button", { name: "Delete case" }).click();
  await expect(page.getByText("Case deleted.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "My Cases" })).toBeVisible();
  await page.getByRole("button", { name: /^Messages/ }).click();
  await expect(messages.getByRole("button", { name: /Client 01 case 1/ }).first()).toBeVisible();
  await expect(messages.getByText("Unshared case")).toHaveCount(0);
  await messages.getByRole("button", { name: "Close messages" }).click();

  // Addresses for other attorneys' clients and cases show nothing about them.
  await page.goto("/portal?client=e2e-roster-secret-client");
  await expect(page.getByRole("heading", { name: "Client not found" })).toBeVisible();
  await page.goto("/portal?matter=e2e-roster-secret-matter");
  await expect(page.getByText("Case unavailable")).toBeVisible();
  await expect(page.getByText(/Secret/)).toHaveCount(0);
});

test("attorney starts a case for an existing client", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login", { waitUntil: "networkidle" });
  await page.locator("#auth-email").fill(ATTORNEY_EMAIL);
  await page.locator("#auth-password").fill(PASSWORD);
  await page.getByRole("button", { name: /Sign In to My Account/i }).click();
  await expect(page.getByRole("heading", { name: "My Cases" })).toBeVisible();

  await page.goto(`/portal?client=${PREFIX}client-5`);
  await expect(page.getByText("1–1 of 1 case")).toBeVisible();
  await page.getByRole("link", { name: "Start New Case" }).click();
  await expect(page.locator("#intake-client-name")).toHaveValue("Client 05");
  await expect(page.locator("#intake-client-email")).toHaveValue("client5@example.com");

  await page.locator('input[type="file"]').first().setInputFiles({
    name: "note.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Agreement signed 2026-01-10. Payment is due in 30 days."),
  });
  await page.getByRole("button", { name: /^Create Case$/i }).click();
  await expect(page.getByText("Case created and added to Client 05's cases.")).toBeVisible({ timeout: 15_000 });

  await page.goto(`/portal?client=${PREFIX}client-5`);
  await expect(page.getByText("1–2 of 2 cases")).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow).toBe(0);
});
