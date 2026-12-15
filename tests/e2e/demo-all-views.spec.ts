import { expect, test, type Page } from "@playwright/test";
import { DEMO_PASSWORD, seedDemoEnvironment } from "../../scripts/seed-demo.mjs";

async function signIn(page: Page, email: string) {
  await page.goto("/login", { waitUntil: "networkidle" });
  await page.locator("#auth-email").fill(email);
  await page.locator("#auth-password").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: /Sign In to Workspace/i }).click();
  await expect(page).toHaveURL(/\/portal/);
}

async function signOut(page: Page) {
  await page.getByTestId("account-portal-trigger").click();
  await page.getByRole("button", { name: /Sign Out/i }).click();
  await expect(page).toHaveURL(/\/login/);
}

test.describe("Demo Smoke Test: Admin, Attorney & Client Views", () => {
  test.beforeAll(async () => {
    await seedDemoEnvironment({
      dataDir: "./data-e2e",
      dbPath: "./data-e2e/e2e.db",
    });
  });

  test("walks through Admin View, Attorney View, and Client View using demo accounts", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 960 });

    // 1. ADMIN VIEW (unchanged)
    await signIn(page, "admin@demo.local");
    await expect(page.getByText("Platform Admin Oversight")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /All Cases & Account Administration/i })
    ).toBeVisible();
    await page.getByRole("button", { name: /Users & Roles/i }).click();
    await expect(page.getByText("attorney@demo.local")).toBeVisible();
    await page.getByRole("button", { name: /Security Audit Log/i }).click();
    await expect(page.getByText(/Security & Oversight Audit Log/i)).toBeVisible();
    await page.getByRole("button", { name: /Pilot Telemetry/i }).click();
    await page.getByRole("button", { name: /My Workspace/i }).click();
    await expect(
      page.getByRole("heading", { name: "Welcome back, Demo Admin" })
    ).toBeVisible();
    await page.getByRole("button", { name: /Admin View/i }).click();
    await expect(page.getByText("Platform Admin Oversight")).toBeVisible();
    await signOut(page);

    // 2. ATTORNEY VIEW
    await signIn(page, "attorney@demo.local");
    await expect(
      page.getByRole("heading", { name: "Welcome back, Amanda Todd" })
    ).toBeVisible();
    await expect(page.getByText("Supervising Attorney")).toBeVisible();
    await expect(page.getByText("1 date suggestion")).toBeVisible();

    // Visiting /attorney while signed in as attorney redirects to /portal
    await page.goto("/attorney");
    await expect(page).toHaveURL(/\/portal/);

    // Open shared matter and inspect attorney-only capabilities
    await page
      .locator(".ja-card")
      .filter({ hasText: "Cascadia Cloud Systems LLC v. Redwood Retail Group Inc." })
      .getByRole("button", { name: /Open Case Packet/i })
      .click();

    await expect(page.getByRole("button", { name: /Action Plan \(1\)/i })).toBeVisible();
    await page.getByRole("button", { name: /Dates & Deadlines/i }).click();
    await expect(page.getByText(/Client Deadline Suggestions \(1\)/i)).toBeVisible();
    await page.getByRole("button", { name: /Approve to Calendar/i }).click();
    await expect(page.getByText(/Client Deadline Suggestions/i)).toHaveCount(0);

    await page.getByRole("button", { name: /Drafts \(2\)/i }).click();
    await page.getByRole("button", { name: /Objective Memo Attorney only/i }).click();
    await expect(
      page.getByRole("button", { name: "Attorney Only", exact: true })
    ).toBeVisible();
    await signOut(page);

    // 3. CLIENT VIEW
    await signIn(page, "client@demo.local");
    await expect(page.getByText("Client Portal")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Welcome back, Dana Lin" })
    ).toBeVisible();
    await expect(
      page.getByText("Cascadia Cloud Systems LLC v. Redwood Retail Group Inc.")
    ).toBeVisible();
    // Private attorney-only matter is not visible to the client
    await expect(
      page.getByText("Apex Logistics Inc. v. Meridian Supply Co.")
    ).toHaveCount(0);

    await page.getByRole("button", { name: /Open My Case/i }).click();
    await expect(
      page.getByText(/Client View · Counsel Reviews Approvals/i)
    ).toBeVisible();

    // Read-only party/role panels + redacted attorney work product
    await expect(page.getByRole("button", { name: /Ask AI/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Action Plan/i })).toHaveCount(0);
    await expect(page.getByText("Rejected Speculative Inference")).toHaveCount(0);
    await expect(page.getByText(/Internal counsel strategy/i)).toHaveCount(0);

    // Answer pending question
    await page.getByRole("button", { name: /^Questions \(1\)/i }).click();
    await page
      .getByPlaceholder("Type your reply...")
      .fill("Sent via certified mail and email on January 10.");
    await page.getByRole("button", { name: /^Reply$/i }).click();
    await expect(
      page.getByText(/Sent via certified mail and email on January 10\./i)
    ).toBeVisible();

    // Add personal deadline and suggest a deadline to counsel
    await page.getByRole("button", { name: /Dates & Deadlines/i }).click();
    await page.getByRole("button", { name: /Add Personal Deadline/i }).click();
    await page
      .getByPlaceholder(/Response to Demand Letter Due/i)
      .fill("Client prep checklist reminder");
    await page.locator('input[type="date"]').fill("2027-01-20");
    await page.getByRole("button", { name: /Save Deadline/i }).click();
    await expect(page.getByText("Client prep checklist reminder")).toBeVisible();

    await page.getByRole("button", { name: /Suggest to Attorney/i }).click();
    await page
      .getByPlaceholder(/Mediation date or response deadline/i)
      .fill("Client proposed status call");
    await page.locator('input[type="date"]').fill("2027-02-10");
    await page.getByRole("button", { name: /Send Suggestion/i }).click();
    await expect(page.getByText("Client proposed status call")).toBeVisible();

    // Self-Help & Drafts: sees shared draft + self-help templates, never Objective Memo
    await page.getByRole("button", { name: /Self-Help & Drafts/i }).click();
    await expect(page.getByText(/Self-Help Document Studio/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /Objective Memorandum/i })).toHaveCount(0);
    await expect(page.getByText("Shared by Counsel (Read-Only)")).toBeVisible();
    await expect(page.getByText("Confidential Case Assessment Memo")).toHaveCount(0);
  });
});
