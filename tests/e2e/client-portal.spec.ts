import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

async function registerClient(page: Page): Promise<string> {
  const email = `portal.${Date.now()}@example.com`;
  await page.goto("/login", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Create Account/i }).click();
  await page.locator("#auth-fullname").fill("Dana Lin");
  await page.locator("#auth-org").fill("Cascadia Cloud Systems LLC");
  await page.locator("#auth-email").fill(email);
  await page.locator("#auth-password").fill("SecurePass123!");
  await page.getByRole("button", { name: /Create My Account/i }).click();
  await expect(page.getByRole("heading", { name: "My Cases" })).toBeVisible();
  return email;
}

/** Nothing scrolls sideways, and the header's controls clear the logo. */
const noSidewaysScroll = (page: Page) =>
  page.evaluate(() => {
    const root = document.documentElement;
    const edges = (selector: string) =>
      [...document.querySelectorAll(selector)].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0);
    const logo = Math.max(...edges(".sh-brand *").map((r) => r.right));
    const controls = Math.min(...edges(".sh-actions > *").map((r) => r.left));
    return root.scrollWidth <= root.clientWidth && logo <= controls;
  });

test("Client opens a case, reviews evidence beside the case, uses Steve, and works on a phone", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await registerClient(page);

  await page.getByRole("button", { name: "Start a Case" }).click();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ja-pw-portal-"));
  try {
    const contract = path.join(tmpDir, "SaaS_Agreement.txt");
    fs.writeFileSync(contract, "SAAS IMPLEMENTATION AGREEMENT\n8.1 Notice and Cure.", "utf8");
    await page.locator('input[type="file"]').first().setInputFiles([contract]);
    await page.getByLabel("Other side (optional)").fill("Redwood Retail Group Inc.");
    await page.getByRole("button", { name: /^Create Case$/i }).click();
    await expect(page.getByTestId("document-preview")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/reading your documents/i)).toHaveCount(0, { timeout: 30_000 });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // A passage opens in the viewer next to the case, without leaving the page.
  const viewer = page.getByTestId("document-preview");
  await page.getByRole("button", { name: /^Source 1:/ }).click();
  await expect(viewer.locator("mark.ja-quote-highlight")).toBeVisible();
  for (const name of ["Case Summary", "Case Strength", "Key Facts", "File Index"]) {
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("tablist")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Case sections" })).toHaveCount(0);

  // Steve: Close and Escape both collapse to the button and keep the chat.
  const open = page.getByTestId("open-steve");
  const chat = page.getByTestId("steve-panel");
  await open.click();
  await chat.getByLabel("Ask Steve a question").fill("What should I do next?");
  await chat.getByRole("button", { name: "Send", exact: true }).click();
  const reply = chat.getByText(/active contract with a cure notice requirement/i);
  await expect(reply).toBeVisible({ timeout: 15_000 });

  // He sends files into the chat, and they are really there to open.
  await chat.getByLabel("Ask Steve a question").fill("Please write my attorney a letter as a PDF");
  await chat.getByRole("button", { name: "Send", exact: true }).click();
  const download = chat.getByRole("link", { name: "Download Letter to my attorney.pdf" });
  await expect(download).toBeVisible({ timeout: 15_000 });
  const file = await page.request.get((await download.getAttribute("href"))!);
  expect(file.headers()["content-type"]).toBe("application/pdf");
  expect((await file.body()).subarray(0, 5).toString()).toBe("%PDF-");
  await chat.getByRole("button", { name: "Close Steve" }).click();
  await expect(chat).toHaveCount(0);
  await open.click();
  await expect(reply).toBeVisible();
  await expect(download).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(chat).toHaveCount(0);

  // Hiring shows the price and needs a clear yes before anything happens.
  await page.getByRole("button", { name: "Hire Attorney" }).click();
  const hire = page.getByRole("dialog");
  await expect(hire.getByText("$295", { exact: true })).toBeVisible();
  await expect(hire.getByText("$395", { exact: true })).toBeVisible();
  await expect(hire.getByText("$495", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(hire).toHaveCount(0);

  for (const width of [820, 375, 320]) {
    await page.setViewportSize({ width, height: 812 });
    await expect.poll(() => noSidewaysScroll(page)).toBe(true);
    await expect(page.getByRole("button", { name: "Upload Document" })).toBeVisible();
  }

  await expect(page.getByRole("banner").getByText("Updated today")).toBeVisible();

  // Back to the list; a case also opens from the keyboard.
  await page.getByRole("main").getByRole("link", { name: "My Cases" }).click();
  const card = page.getByTestId("case-card");
  await expect(card).toHaveCount(1);
  await expect.poll(() => noSidewaysScroll(page)).toBe(true);
  await card.getByRole("link", { name: /^(?!Delete).+ v\. / }).first().focus();
  await page.keyboard.press("Enter");
  await expect(viewer).toBeVisible();
  expect(errors).toEqual([]);
});

test("Client updates their details, email and password in account settings", async ({
  page,
}) => {
  const email = await registerClient(page);
  const newEmail = email.replace("portal.", "renamed.");
  const openSettings = async () => {
    // Shown once the page has loaded its cases and responds to clicks.
    await expect(page.getByRole("button", { name: "Start a Case" })).toBeVisible();
    await page.getByTestId("account-portal-trigger").click();
    await page.getByRole("menuitem", { name: "Account Settings" }).click();
    await expect(page.getByRole("heading", { name: "Account Settings" })).toBeVisible();
  };
  const settings = page.getByRole("dialog", { name: "Account Settings" });

  await openSettings();
  // Sign-in options that aren't set up are not shown.
  await expect(settings.getByText(/GitHub/)).toHaveCount(0);

  await settings.getByLabel("Name", { exact: true }).fill("Dana Q. Lin");
  await settings.getByLabel("Phone number").fill("(415) 555-0132");
  await settings.getByLabel("Street address, line 1").fill("500 Market St");
  await settings.getByLabel("Street address, line 2 (optional)").fill("Suite 4");
  await settings.getByLabel("City").fill("San Francisco");
  await settings.getByLabel("State").selectOption({ label: "California" });
  await settings.getByLabel("ZIP code").fill("94105");
  await settings.getByLabel("Email", { exact: true }).fill(newEmail);
  await settings.locator("#cp-email-password").fill("not-my-password");
  await settings.getByRole("button", { name: "Save details" }).click();
  await expect(settings.getByRole("alert")).toContainText(/current password/i);
  await settings.locator("#cp-email-password").fill("SecurePass123!");
  await settings.getByRole("button", { name: "Save details" }).click();
  await expect(settings.getByRole("status").filter({ hasText: newEmail })).toBeVisible();

  // It opens over the page and closes back to it, but not over unsaved changes.
  await settings.getByLabel("City").fill("Oakland");
  await page.keyboard.press("Escape");
  const leave = page.getByRole("dialog", { name: "Leave without saving?" });
  await leave.getByRole("button", { name: "Keep editing" }).click();
  await expect(settings.getByLabel("City")).toHaveValue("Oakland");
  await settings.getByRole("button", { name: "Close" }).click();
  await leave.getByRole("button", { name: "Leave" }).click();
  await expect(settings).toHaveCount(0);
  await expect(page).toHaveURL(/\/portal$/);
  await openSettings();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Account Settings" })).toBeVisible();
  await expect(settings.getByLabel("Name", { exact: true })).toHaveValue("Dana Q. Lin");
  await expect(settings.getByLabel("Phone number")).toHaveValue("(415) 555-0132");
  await expect(settings.getByLabel("Street address, line 1")).toHaveValue("500 Market St");
  await expect(settings.getByLabel("Street address, line 2 (optional)")).toHaveValue("Suite 4");
  await expect(settings.getByLabel("City")).toHaveValue("San Francisco");
  await expect(settings.getByLabel("State")).toHaveValue("CA");
  await expect(settings.getByLabel("ZIP code")).toHaveValue("94105");

  await settings.getByLabel("Current password").fill("SecurePass123!");
  await settings.getByLabel("New password", { exact: true }).fill("EvenBetter456!");
  await settings.getByLabel("Confirm new password").fill("EvenBetter456!");
  await settings.getByRole("button", { name: "Change password" }).click();
  await expect(settings.getByText(/Password saved/i)).toBeVisible();

  await page.setViewportSize({ width: 320, height: 640 });
  await expect.poll(() => noSidewaysScroll(page)).toBe(true);

  const signIn = (password: string) =>
    page.request.post("/api/auth/login", { data: { email: newEmail, password } });
  expect((await signIn("SecurePass123!")).status()).toBe(401);
  expect((await signIn("EvenBetter456!")).status()).toBe(200);
});

test("Animations finish with everything visible, and stop for people who want less", async ({ page }) => {
  const articles = page.locator(".lg-main > article");
  const opacities = () => articles.evaluateAll((all) => all.map((el) => getComputedStyle(el).opacity));

  // Further down the page, text waits to be scrolled to. Then it stays.
  await page.goto("/legal", { waitUntil: "networkidle" });
  await expect.poll(async () => (await opacities()).includes("0")).toBe(true);
  const count = await articles.count();
  for (let i = 0; i < count; i++) {
    await articles.nth(i).evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
    await expect(articles.nth(i)).toHaveCSS("opacity", "1");
  }

  // A popup fades after it closes, and leaves nothing behind.
  await page.getByRole("button", { name: "Contact", exact: true }).click();
  const contact = page.locator("dialog.ad-dialog:not([data-leaving])");
  await expect(contact).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(contact).toHaveCount(0);
  await expect(page.locator("[data-leaving]")).toHaveCount(0);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload({ waitUntil: "networkidle" });
  expect(new Set(await opacities())).toEqual(new Set(["1"]));
});
