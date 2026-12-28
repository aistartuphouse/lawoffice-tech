import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

async function shot(page: Page, name: string) {
  if (!process.env.SHARE_SHOTS) return;
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(process.env.SHARE_SHOTS, `${name}.png`) });
}
const names = async (page: Page) => (await page.context().cookies()).map((c) => c.name);

test("A visitor accepts or declines cookies, and can change their mind", async ({ page }) => {
  const notice = page.getByTestId("cookie-notice");
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await expect(notice).toBeVisible();
  expect(await names(page)).toEqual([]);
  await shot(page, "cookies-desktop");

  // On a phone it fits, and leaves Steve's button free.
  await page.setViewportSize({ width: 360, height: 740 });
  const box = (await notice.boundingBox())!;
  const steve = (await page.getByTestId("open-steve").boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(steve.y);
  await shot(page, "cookies-phone");
  await page.setViewportSize({ width: 1280, height: 800 });

  await notice.getByRole("button", { name: "Decline" }).click();
  await expect(notice).toHaveCount(0);
  await page.goto("/login");
  await expect(page.locator("#auth-email")).toBeVisible();
  await expect(notice).toHaveCount(0);

  // Cookie Settings brings it back with the current answer.
  await page.getByRole("contentinfo").getByRole("button", { name: "Cookie Settings" }).click();
  await expect(notice).toContainText("You declined optional cookies.");
  await notice.getByRole("button", { name: "Accept" }).click();
  await expect(notice).toHaveCount(0);

  // With permission, signing in is remembered. Declining forgets it.
  await page.getByRole("button", { name: "Create Account" }).click();
  await page.locator("#auth-fullname").fill("Cookie Tester");
  await page.locator("#auth-email").fill(`cookies.${Date.now()}@example.com`);
  await page.locator("#auth-password").fill("SecurePass123!");
  await page.getByRole("button", { name: "Create My Account" }).click();
  await page.waitForURL(/portal|start/);
  expect(await names(page)).toEqual(expect.arrayContaining(["ja_session", "ja_cookie_choice", "ja_last_signin"]));

  await page.goto("/legal#cookies");
  await page.getByRole("main").getByRole("button", { name: "Cookie Settings" }).click();
  await notice.getByRole("button", { name: "Decline" }).click();
  await expect(notice).toHaveCount(0);
  expect(await names(page)).not.toContain("ja_last_signin");
  // Still signed in.
  expect(await names(page)).toContain("ja_session");
});
