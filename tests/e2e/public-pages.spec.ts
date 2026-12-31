import { expect, test } from "@playwright/test";

test("Someone who forgot their password or email finds help on the sign-in page", async ({ page }) => {
  await page.goto("/login");
  // Only creating an account asks for agreement to the terms.
  const agreement = page.getByRole("main").getByText("By creating an account you agree to our");
  await expect(agreement).toHaveCount(0);
  await page.getByRole("button", { name: "Create Account", exact: true }).click();
  await expect(agreement).toBeVisible();
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await page.locator("#auth-email").fill("someone@example.com");
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
  await expect(page.locator("#auth-email")).toHaveValue("someone@example.com");
  await page.getByRole("button", { name: "Email Me a Link" }).click();
  // Email is off here, so it says that instead of promising one.
  await expect(page.getByRole("status").filter({ hasText: "can't email reset links" })).toBeVisible();
  await page.getByRole("button", { name: "Back to sign in" }).click();

  await page.getByRole("button", { name: "Forgot email?" }).click();
  await expect(page.getByRole("heading", { name: "Find your email" })).toBeVisible();
  await page.getByRole("main").getByRole("button", { name: "contact us" }).click();
  await expect(page.getByRole("dialog", { name: "Contact us" })).toBeVisible();

  // A link that doesn't work says why, and its token doesn't stay in the address bar.
  await page.goto("/reset-password#made-up");
  await expect(page).toHaveURL(/\/reset-password$/);
  await page.locator("#auth-password").fill("Br4ndNewPass!");
  await page.getByRole("button", { name: "Save New Password" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("expired or was already used");
});

test("The four plans sit in one even row, and stack without spilling on small screens", async ({ page }) => {
  const cards = page.locator("#pricing .price-card");
  const boxes = () =>
    cards.evaluateAll((all) =>
      all.map((c) => {
        const r = c.getBoundingClientRect();
        const b = c.querySelector(".btn")!.getBoundingClientRect();
        return { top: Math.round(r.top), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height), button: Math.round(b.top) };
      })
    );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#pricing");
  await expect(cards).toHaveCount(4);
  await expect(cards.first().locator(".price-amount")).toHaveText("Free");
  await expect.poll(async () => new Set((await boxes()).map((b) => `${b.top} ${b.width} ${b.height} ${b.button}`)).size).toBe(1);
  expect(new Set((await boxes()).map((b) => b.left)).size).toBe(4);
  for (const width of [1180, 1000, 768, 360]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect(await cards.evaluateAll((all) => all.every((c) => c.scrollWidth <= c.clientWidth))).toBe(true);
  }
});
