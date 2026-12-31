import crypto from "node:crypto";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test, type Page } from "@playwright/test";

const PREFIX = "e2e-dir-";
const PASSWORD = "SecurePass123!";
// Other tests add accounts to the same database, so searches use this domain.
const DOMAIN = "directory.example";

function openDb() {
  const db = new DatabaseSync(path.resolve("./data-e2e/e2e.db"));
  db.exec("PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON");
  return db;
}

function seedDirectory() {
  const db = openDb();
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
     VALUES (?, ?, 'Noah Kim', 'noah@${DOMAIN}', 'Ashford', ?, 'Contract Dispute', '', ?, 'normal', 'clear', 1, ?, ?, ?)`
  );
  const share = db.prepare("INSERT INTO matter_access VALUES (?, ?, ?, ?)");
  try {
    db.exec(`DELETE FROM matters WHERE id LIKE '${PREFIX}%' OR owner_user_id LIKE '${PREFIX}%'`);
    db.exec(`DELETE FROM users WHERE id LIKE '${PREFIX}%'`);
    const user = (id: string, name: string, role: string, login: string | null = now) =>
      addUser.run(PREFIX + id, `${id}@${DOMAIN}`, name, role, login);
    user("root", "Rae Root", "admin");
    user("elena", "Elena Morgan", "attorney");
    user("noah", "Noah Kim", "client");
    user("priya", "Priya Rao", "staff", null);
    for (let i = 1; i <= 8; i++) user(`extra${i}`, `Extra Person ${i}`, "client");
    for (let i = 1; i <= 3; i++) {
      const id = `${PREFIX}case-${i}`;
      addMatter.run(
        id, `Directory case ${i}`, i === 2 ? "Ohio" : "Texas",
        i === 3 ? "declined" : "attorney_review", `${PREFIX}elena`, now, now
      );
      share.run(id, `${PREFIX}elena`, "owner", now);
    }
    share.run(`${PREFIX}case-1`, `${PREFIX}noah`, "viewer", now);
  } finally {
    db.close();
  }
}

async function signIn(page: Page, id: string) {
  await page.goto("/login", { waitUntil: "networkidle" });
  await page.locator("#auth-email").fill(`${id}@${DOMAIN}`);
  await page.locator("#auth-password").fill(PASSWORD);
  await page.getByRole("button", { name: /Sign In to My Account/i }).click();
  await expect(page).toHaveURL(/\/portal/);
}

const search = (page: Page) =>
  page.getByRole("searchbox", { name: "Search by name, company or email" });

// The tests use the same seeded people, and later ones build on earlier ones.
test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ playwright }) => {
  // The first request creates the tables.
  const api = await playwright.request.newContext();
  await api.get("http://127.0.0.1:3100/portal");
  await api.dispose();
  seedDirectory();
});

test("admin finds a user, opens their case, and comes back to the same place", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, "root");
  await expect(page.getByRole("heading", { name: "Admin Dashboard" })).toBeVisible();

  await search(page).fill(DOMAIN);
  await expect(page.getByText("1–8 of 12 users")).toBeVisible();
  await page.getByRole("button", { name: "Page 2" }).click();
  await expect(page.getByText("9–12 of 12 users")).toBeVisible();
  await search(page).fill(`elena@${DOMAIN}`);
  await expect(page.getByText("1–1 of 1 user")).toBeVisible();
  // Anywhere in the row opens the user.
  await page.getByRole("cell", { name: `elena@${DOMAIN}` }).click();

  await expect(page).toHaveURL(new RegExp(`user=${PREFIX}elena`));
  await expect(page.getByRole("heading", { name: "Elena Morgan" })).toBeVisible();
  await expect(page.getByText("Mar 12, 2024")).toBeVisible();
  await expect(page.getByTestId("case-card")).toHaveCount(3);
  await page.getByRole("searchbox", { name: "Search cases" }).fill("ohio");
  await expect(page.getByTestId("case-card")).toHaveCount(1);

  // The case opens as the administrator, with a way back to this user.
  await page.getByRole("link", { name: "Directory case 2" }).click();
  await expect(page.getByRole("heading", { name: "Directory case 2", level: 1 })).toBeVisible();
  await page.reload();
  await page.getByRole("main").getByRole("link", { name: "User's cases" }).click();
  await expect(page.getByTestId("case-card")).toHaveCount(3);

  // Within one visit, the search is still there too.
  await page.getByRole("searchbox", { name: "Search cases" }).fill("ohio");
  await expect(page.getByTestId("case-card")).toHaveCount(1);
  await page.getByRole("link", { name: "Directory case 2" }).click();
  await expect(page.getByRole("heading", { name: "Directory case 2", level: 1 })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("searchbox", { name: "Search cases" })).toHaveValue("ohio");
  await expect(page.getByTestId("case-card")).toHaveCount(1);

  await page.getByRole("link", { name: "Back to Users" }).click();
  await search(page).fill(DOMAIN);
  await expect(page.getByText("1–8 of 12 users")).toBeVisible();
  await page.getByRole("button", { name: "Page 2" }).click();
  await page.getByRole("link", { name: "Priya Rao" }).click();
  await expect(page.getByText("Never", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "No cases associated with this user" })
  ).toBeVisible();
  await page.goBack();
  await expect(search(page)).toHaveValue(DOMAIN);
  await expect(page.getByText("9–12 of 12 users")).toBeVisible();
  await expect(page.getByRole("link", { name: "Priya Rao" })).toBeFocused();

  // Unknown people get a clear answer.
  await page.goto("/portal?user=nobody");
  await expect(page.getByRole("heading", { name: "User not found" })).toBeVisible();
});

test("a search typed before the page finishes loading is kept", async ({ page }) => {
  await signIn(page, "root");
  await expect(page.getByRole("heading", { name: "Admin Dashboard" })).toBeVisible();
  await page.waitForLoadState("networkidle");

  // The page arrives, but its scripts are held back until the search is typed.
  let release = () => {};
  const typed = new Promise<void>((resolve) => (release = resolve));
  await page.route(/_next\/static\/.*\.js/, async (route) => {
    await typed;
    await route.continue();
  });
  await page.reload({ waitUntil: "commit" });
  await search(page).fill(`elena@${DOMAIN}`);
  release();

  await expect(page.getByText("1–1 of 1 user")).toBeVisible();
  await expect(search(page)).toHaveValue(`elena@${DOMAIN}`);
});

test("admin assigns and removes a case, and manages the account", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, "root");
  await page.goto(`/portal?user=${PREFIX}priya`);

  const manage = async (item: string) => {
    await page.getByRole("button", { name: "Manage Priya Rao's account" }).click();
    await page.getByRole("menuitem", { name: item }).click();
  };
  await manage("Assign existing case");
  const dialog = page.getByRole("dialog", { name: "Assign existing case" });
  await dialog.getByRole("searchbox").fill("directory case 1");
  await dialog.getByRole("radio", { name: /Directory case 1/ }).check();
  await dialog.getByRole("button", { name: "Assign case" }).click();
  await expect(page.getByText("Priya Rao was added to Directory case 1.")).toBeVisible();
  await expect(page.getByTestId("case-card")).toHaveCount(1);

  await page.getByRole("button", { name: "More actions for Directory case 1" }).click();
  await page.getByRole("menuitem", { name: "Remove from this case" }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "No cases associated with this user" })
  ).toBeVisible();

  await manage("Change role");
  await page.getByRole("radio", { name: /^Attorney/ }).check();
  await page.getByRole("dialog").getByRole("button", { name: "Change role" }).click();
  await expect(page.getByText("Priya Rao is now an attorney.")).toBeVisible();
  await manage("Deactivate account");
  await page.getByRole("button", { name: "Deactivate", exact: true }).click();
  await expect(page.getByText("Deactivated", { exact: true })).toBeVisible();
  await manage("Activate account");
  await page.getByRole("button", { name: "Activate", exact: true }).click();
  await expect(page.getByText("Active", { exact: true })).toBeVisible();

  // The same change, straight from the dashboard.
  await page.goto("/portal");
  await search(page).fill(DOMAIN);
  await expect(page.getByRole("button", { name: "Attorney. Change Priya Rao's role" })).toHaveCount(0);
  await page.getByRole("button", { name: "Page 2" }).click();
  await page.getByRole("button", { name: "Attorney. Change Priya Rao's role" }).click();
  // A role that opens every case is confirmed first.
  await page.getByRole("menuitemradio", { name: "Admin", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Attorney. Change Priya Rao's role" }).click();
  await expect(page.getByRole("menuitemradio", { name: "Attorney" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("menuitemradio", { name: "Client", exact: true }).click();
  await expect(page.getByText("Priya Rao is now a client.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Client. Change Priya Rao's role" })).toBeVisible();

  // A client's level can be changed there too. Nobody else has one.
  await page.getByRole("button", { name: "Level 1, AI Self-Help. Change Priya Rao's level" }).click();
  await expect(page.getByRole("menuitemradio")).toHaveCount(4);
  await page.getByRole("menuitemradio", { name: /Guided Support/ }).click();
  await expect(page.getByText("Priya Rao is now on level 2, Guided Support.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Level 2, Guided Support. Change Priya Rao's level" })).toBeVisible();
  await search(page).fill(`root@${DOMAIN}`);
  await expect(page.getByRole("link", { name: "Rae Root" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Change Rae Root's (role|level)/ })).toHaveCount(0);

  // Your own account can't be demoted or locked out from here.
  await page.goto(`/portal?user=${PREFIX}root`);
  await page.getByRole("button", { name: "Manage Rae Root's account" }).click();
  await expect(page.getByRole("menuitem", { name: "View account activity" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Change role" })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: /Deactivate/ })).toHaveCount(0);
});

test("a case started from a client's page belongs to them and the people added", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, "root");
  await page.goto(`/portal?user=${PREFIX}noah`);
  await expect(page.getByTestId("case-card")).toHaveCount(1);
  await page.getByRole("link", { name: "Start New Case" }).click();

  const added = page.getByRole("list", { name: "People added" });
  await expect(added.getByText("Noah Kim")).toBeVisible();
  await expect(page.locator("#intake-client-name")).toHaveValue("Noah Kim");
  await page
    .getByRole("textbox", { name: "Add a client, attorney or staff member by name or email" })
    .fill(`elena@${DOMAIN}`);
  await page.getByRole("list", { name: "Matching accounts" }).getByRole("button").click();
  await expect(added.getByRole("listitem")).toHaveCount(2);
  await page.locator('input[type="file"]').first().setInputFiles({
    name: "note.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Ashford has not paid the invoice dated March 3, 2026."),
  });
  await page.getByRole("button", { name: "Create Case" }).click();

  await expect(
    page.getByText("Case created. Noah Kim and Elena Morgan can open it now.")
  ).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("navigation", { name: "Case sections" })).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "User's cases" }).click();
  await expect(page.getByTestId("case-card")).toHaveCount(2);
  await page.goto(`/portal?user=${PREFIX}elena`);
  await expect(page.getByTestId("case-card")).toHaveCount(4);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    )
  ).toBe(0);
});

test("other roles can't reach the directory by changing the address", async ({ page }) => {
  await signIn(page, "elena");
  await page.goto(`/portal?user=${PREFIX}noah`);
  await expect(page.getByRole("heading", { name: "My Cases" })).toBeVisible();
  for (const url of [
    "/api/admin/users",
    "/api/admin/cases",
    "/api/admin/status",
    "/api/admin/super/account",
    `/api/admin/users/${PREFIX}noah`,
    `/api/admin/users/${PREFIX}noah/matters`,
    `/api/admin/users/${PREFIX}noah/activity`,
  ]) {
    expect((await page.request.get(url)).status()).toBe(403);
  }
});
