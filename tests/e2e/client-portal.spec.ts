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
  await page.getByRole("button", { name: /Create Account & Enter/i }).click();
  await expect(page.getByRole("heading", { name: "My Cases" })).toBeVisible();
  return email;
}

const noSidewaysScroll = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth
  );

test("Client opens a case, reviews evidence beside the case, uses Steve, and works on a phone", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await registerClient(page);

  await page.getByRole("button", { name: /Start Your First Case/i }).click();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ja-pw-portal-"));
  try {
    const contract = path.join(tmpDir, "SaaS_Agreement.txt");
    fs.writeFileSync(contract, "SAAS IMPLEMENTATION AGREEMENT\n8.1 Notice and Cure.", "utf8");
    await page.locator('input[type="file"]').first().setInputFiles([contract]);
    await page.getByPlaceholder(/Redwood Retail Group Inc\./i).fill("Redwood Retail Group Inc.");
    await page.getByRole("button", { name: /Scan Files & Build Attorney Brief/i }).click();
    await expect(page.getByTestId("document-preview")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/reading your documents/i)).toHaveCount(0, { timeout: 30_000 });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // A passage opens in the viewer next to the case, without leaving the overview.
  const viewer = page.getByTestId("document-preview");
  await page.getByRole("button", { name: /View (evidence|passage)/i }).first().click();
  await expect(viewer.locator("mark.ja-quote-highlight")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Tasks & Deadlines" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Case Timeline" })).toBeVisible();

  // One page: no section tabs, extra-tools menu or document status tags.
  await expect(page.getByRole("tablist")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Case sections" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "More case tools" })).toHaveCount(0);

  // The timeline opens once, the first time it is scrolled to.
  const timeline = page.getByRole("region", { name: "Case Timeline" });
  await expect(timeline.getByRole("listitem").first()).toBeAttached();
  await expect(timeline).toHaveAttribute("data-reveal", "waiting");
  // Repeated because opening the passage may still be scrolling the page itself.
  await expect(async () => {
    await page.mouse.wheel(0, 20_000);
    await expect(timeline).toHaveAttribute("data-reveal", "playing", { timeout: 500 });
  }).toPass({ timeout: 8_000 });
  await expect(timeline).not.toHaveAttribute("data-reveal", /./);
  await page.getByRole("button", { name: "Full timeline" }).click();
  await page.getByRole("button", { name: "Back to case" }).click();
  await expect(timeline).toBeVisible();
  await expect(timeline).not.toHaveAttribute("data-reveal", /./);

  // Steve: ask, minimize without losing the conversation, close with Escape.
  await page.getByRole("button", { name: "Ask Steve" }).click();
  const chat = page.getByTestId("case-chat-panel");
  const box = page.getByLabel("Message Steve");
  await expect(box).toBeFocused();
  await box.fill("What should I do next?");
  await page.getByLabel("Send message").click();
  const reply = chat.getByText(/active contract with a cure notice requirement/i);
  await expect(reply).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Minimize chat" }).click();
  await expect(reply).toBeHidden();
  await page.getByRole("button", { name: "Restore chat" }).click();
  await expect(reply).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(chat).toHaveCount(0);

  for (const width of [820, 375, 320]) {
    await page.setViewportSize({ width, height: 812 });
    await expect.poll(() => noSidewaysScroll(page)).toBe(true);
    await expect(page.getByRole("link", { name: "Documents" })).toBeVisible();
  }

  // Back to the list; a case also opens from the keyboard.
  await page.getByRole("button", { name: "Back to My Cases" }).click();
  const card = page.getByTestId("case-card");
  await expect(card).toHaveCount(1);
  await expect.poll(() => noSidewaysScroll(page)).toBe(true);
  await card.getByRole("button", { name: /^(?!Delete).+ v\. / }).first().focus();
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
    await expect(page.getByRole("button", { name: "Start Your First Case" })).toBeVisible();
    await page.getByTestId("account-portal-trigger").click();
    await page.getByRole("menuitem", { name: /Account & settings/i }).click();
  };
  const dialog = page.getByRole("dialog", { name: "Account Settings" });

  await openSettings();
  await expect(dialog).toBeVisible();
  // None of the old preferences are offered.
  await expect(dialog.getByRole("combobox")).toHaveCount(0);
  await expect(dialog.getByText(/isn.t available on this site yet/i)).toBeVisible();

  await dialog.getByLabel("Account name").fill("Dana Q. Lin");
  await dialog.getByLabel("Phone number").fill("(415) 555-0132");
  await dialog.getByLabel("Address").fill("500 Market St\nSan Francisco, CA 94105");
  await dialog.getByLabel("Email").fill(newEmail);
  await dialog.locator("#cp-email-password").fill("not-my-password");
  await dialog.getByRole("button", { name: "Save details" }).click();
  await expect(dialog.getByRole("alert")).toContainText(/current password/i);
  await dialog.locator("#cp-email-password").fill("SecurePass123!");
  await dialog.getByRole("button", { name: "Save details" }).click();
  await expect(dialog.getByRole("status").filter({ hasText: newEmail })).toBeVisible();

  // Unsaved edits are not lost by accident.
  await dialog.getByLabel("Phone number").fill("(415) 555-0199");
  await page.keyboard.press("Escape");
  await expect(dialog.getByText(/changes that aren.t saved/i)).toBeVisible();
  await dialog.getByRole("button", { name: "Discard" }).click();
  await expect(dialog).toHaveCount(0);

  await page.reload();
  await openSettings();
  await expect(dialog.getByLabel("Account name")).toHaveValue("Dana Q. Lin");
  await expect(dialog.getByLabel("Phone number")).toHaveValue("(415) 555-0132");
  await expect(dialog.getByLabel("Address")).toHaveValue("500 Market St\nSan Francisco, CA 94105");

  await dialog.getByLabel("Current password").fill("SecurePass123!");
  await dialog.getByLabel("New password", { exact: true }).fill("EvenBetter456!");
  await dialog.getByLabel("Confirm new password").fill("EvenBetter456!");
  await dialog.getByRole("button", { name: "Change password" }).click();
  await expect(dialog.getByText(/Password saved/i)).toBeVisible();

  await page.setViewportSize({ width: 320, height: 640 });
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId("account-portal-trigger")).toBeFocused();

  const signIn = (password: string) =>
    page.request.post("/api/auth/login", { data: { email: newEmail, password } });
  expect((await signIn("SecurePass123!")).status()).toBe(401);
  expect((await signIn("EvenBetter456!")).status()).toBe(200);
});
