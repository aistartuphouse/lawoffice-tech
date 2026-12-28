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

  test("walks through Admin View and Attorney View using demo accounts", async ({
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
  });

  test("walks through Client View using the demo account", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 960 });
    await signIn(page, "client@demo.local");
    await expect(page.getByRole("heading", { name: "My Cases" })).toBeVisible();
    // Private attorney-only matter is not visible to the client
    await expect(
      page.getByText("Apex Logistics Inc. v. Meridian Supply Co.")
    ).toHaveCount(0);

    await page
      .getByRole("button", {
        name: "Cascadia Cloud Systems LLC v. Redwood Retail Group Inc.",
      })
      .click();
    await expect(page.getByTestId("document-preview")).toBeVisible();

    // Read-only party/role panels + redacted attorney work product
    await expect(page.getByRole("button", { name: /Ask AI/i })).toHaveCount(0);
    await expect(page.getByText(/Action Plan/i)).toHaveCount(0);
    await expect(page.getByText("Rejected Speculative Inference")).toHaveCount(0);
    await expect(page.getByText(/Internal counsel strategy/i)).toHaveCount(0);
    await expect(page.getByText(/Internal counsel note/i)).toHaveCount(0);

    // A quoted passage is highlighted on the real PDF page
    await page.getByRole("button", { name: /View (evidence|passage)/i }).first().click();
    await expect(page.locator(".cp-pdf-highlight").first()).toBeVisible();

    // Answer pending question
    await page.getByRole("button", { name: "Contact Attorney" }).click();
    await page
      .getByPlaceholder("Type your reply...")
      .fill("Sent via certified mail and email on January 10.");
    await page.getByRole("button", { name: /^Reply$/i }).click();
    await expect(
      page.getByText(/Sent via certified mail and email on January 10\./i)
    ).toBeVisible();

    // Add personal deadline and suggest a deadline to counsel
    await page.getByRole("button", { name: "Back to case" }).click();
    await page.getByRole("button", { name: /^(Open tasks and calendar|View all \d+ tasks)/ }).click();
    const dates = page.getByRole("region", { name: "Dates and deadlines" });
    await dates.getByRole("button", { name: /Add Personal Deadline/i }).click();
    await page
      .getByPlaceholder(/Response to Demand Letter Due/i)
      .fill("Client prep checklist reminder");
    await dates.locator('input[type="date"]').fill("2027-01-20");
    await dates.getByRole("button", { name: /Save Deadline/i }).click();
    await expect(dates.getByText("Client prep checklist reminder").first()).toBeVisible();

    await dates.getByRole("button", { name: /Suggest to Attorney/i }).click();
    await page
      .getByPlaceholder(/Mediation date or response deadline/i)
      .fill("Client proposed status call");
    await dates.locator('input[type="date"]').fill("2027-02-10");
    await dates.getByRole("button", { name: /Send Suggestion/i }).click();
    await expect(dates.getByText("Client proposed status call").first()).toBeVisible();

    // Counsel's private memo is never sent to the client
    const caseRes = await page.request.get("/api/matters/demo-matter-shared-001");
    expect(caseRes.ok()).toBe(true);
    expect(await caseRes.text()).not.toContain("Confidential Case Assessment Memo");

    // Completing one of their own dates from the overview is saved
    await page.getByRole("button", { name: "Back to case" }).click();
    await page
      .getByRole("checkbox", { name: 'Mark "Upload signed delivery receipt" done' })
      .click();
    await expect
      .poll(async () => {
        const res = await page.request.get("/api/matters/demo-matter-shared-001");
        const { workspace } = await res.json();
        return workspace.deadlines.find(
          (d: { id: string }) => d.id === "demo-dl-personal"
        )?.completed;
      })
      .toBe(true);
  });
});
