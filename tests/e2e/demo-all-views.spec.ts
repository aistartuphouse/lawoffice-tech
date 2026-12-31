import { expect, test, type Page } from "@playwright/test";
import { DEMO_PASSWORD, seedDemoEnvironment } from "../../scripts/seed-demo.mjs";

async function signIn(page: Page, email: string) {
  await page.goto("/login", { waitUntil: "networkidle" });
  await page.locator("#auth-email").fill(email);
  await page.locator("#auth-password").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: /Sign In to My Account/i }).click();
  await expect(page).toHaveURL(/\/portal/);
}

async function signOutAdmin(page: Page) {
  await page.getByTestId("account-portal-trigger").click();
  await page.getByRole("menuitem", { name: "Sign Out" }).click();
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

    // 1. ADMIN VIEW: the people first, every other tool in one menu
    await signIn(page, "admin@demo.local");
    await expect(page.getByRole("heading", { name: "Admin Dashboard" })).toBeVisible();
    await page.getByRole("searchbox").fill("attorney@demo.local");
    await expect(page.getByText("1–1 of 1 user")).toBeVisible();

    const openTool = async (name: string) => {
      await page.getByRole("button", { name: "Admin Tools" }).click();
      await page.getByRole("menuitem", { name }).click();
    };
    await openTool("Security Audit Log");
    await expect(page.getByRole("heading", { name: "Security Audit Log" })).toBeVisible();
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "Export logs" }).click();
    expect((await download).suggestedFilename()).toMatch(/^security-log-\d{4}-\d\d-\d\d\.csv$/);
    for (const name of [
      "Pilot Telemetry",
      "Purchases",
      "Sales Pipeline",
      "Support",
      "Attorney Network",
    ]) {
      await openTool(name);
      await expect(page.getByRole("heading", { name }).first()).toBeVisible();
    }
    await openTool("My Workspace");
    await expect(page.getByRole("heading", { name: "My Cases" })).toBeVisible();

    // A case opens in the workspace counsel uses
    await openTool("All Cases");
    // Other tests open cases between the same parties.
    await page
      .getByRole("link", { name: /^View case: Cascadia Cloud Systems LLC v\. Redwood/ })
      .and(page.locator('[href*="demo-matter-shared-001"]'))
      .click();
    await expect(page.getByTestId("document-preview")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Timeline, tasks and deadlines" })).toBeVisible();
    await signOutAdmin(page);

    // 2. ATTORNEY VIEW
    await signIn(page, "attorney@demo.local");
    await expect(page.getByRole("heading", { name: "My Cases" })).toBeVisible();
    // Once this is there, the page is ready to be used.
    await expect(page.getByTestId("case-card").first()).toBeVisible();
    // Long case names fit on a phone.
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.getByRole("button", { name: /^Messages/ }).click();
    await expect(
      page.getByRole("dialog", { name: "Messages" }).getByRole("button", { name: /Potential conflict/ })
    ).toBeVisible();
    await page.keyboard.press("Escape");

    // Visiting /attorney while signed in as attorney redirects to /portal
    await page.goto("/attorney");
    await expect(page).toHaveURL(/\/portal/);

    // Client, then their case, then the attorney-only parts of the workspace
    await page.getByRole("main").getByRole("link", { name: "My Clients" }).click();
    await page.getByRole("link", { name: "Dana Lin" }).click();
    await page
      .getByRole("link", {
        name: "View case: Cascadia Cloud Systems LLC v. Redwood Retail Group Inc.",
      })
      .click();
    // A source opens beside the case, on the page and passage it came from
    await expect(page.getByRole("heading", { name: "Reviews and requests" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Hire Attorney" })).toHaveCount(0);
    await page.getByRole("button", { name: /^Source 1:/ }).click();
    await expect(page.locator(".cp-pdf-highlight").first()).toBeVisible();

    // Attorneys have no row of tabs: the rest of the work is under More.
    await expect(page.getByRole("navigation", { name: "Case sections" })).toHaveCount(0);
    const openSection = async (name: string) => {
      await page.getByRole("button", { name: "Attorney Tools", exact: true }).click();
      await page.getByRole("menuitem", { name }).click();
    };
    await openSection("Evidence Review");
    await page.getByRole("button", { name: "Approve", exact: true }).first().click();
    await page.getByRole("button", { name: "Approved", exact: true }).click();
    await expect(page.locator(".ev-list > li").first()).toBeVisible();

    // The memo is prepared from the record, and whoever prepared it can't sign it off alone
    await openSection("Attorney Memo");
    await page.getByRole("button", { name: "Prepare Attorney Memo" }).click();
    const steps = page.getByRole("region", { name: "Review steps" });
    await expect(steps.getByText("You worked on this document, so someone else on the case has to verify it.")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("heading", { name: /Statement of Facts/i })).toBeVisible();
    await expect(steps.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);

    await openSection("Drafting");
    await expect(page.getByRole("button", { name: /Demand Letter to Redwood/ })).toBeVisible();
    await page.getByRole("button", { name: "Back to the case" }).click();
    await expect(page.getByRole("heading", { name: "Reviews and requests" })).toBeVisible();
  });

  test("keyboard focus is never lost, and every screen has its own title", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 960 });
    await signIn(page, "attorney@demo.local");
    await expect(page.getByTestId("case-card").first()).toBeVisible();
    await expect(page).toHaveTitle("My Cases | lawoffice.tech");

    // Messages gives focus back to its button.
    const messages = page.getByRole("button", { name: /^Messages/ });
    await messages.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "Messages" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(messages).toBeFocused();

    await page.goto("/portal?matter=demo-matter-shared-001");
    await expect(page).toHaveTitle("Cascadia Cloud Systems LLC v. Redwood Retail Group Inc. | lawoffice.tech");
    const tools = page.getByRole("button", { name: "Attorney Tools" });
    const choose = async (name: string) => {
      await tools.focus();
      await page.keyboard.press("Enter");
      await page.getByRole("menuitem", { name }).focus();
      await page.keyboard.press("Enter");
    };

    // A question opens on Cancel, and Escape puts focus back.
    await choose("Decline case");
    const question = page.getByRole("alertdialog");
    await expect(question.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(question).toHaveCount(0);
    await expect(tools).toBeFocused();

    await choose("People on this case");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tools).toBeFocused();

    // A section takes focus when it opens, and its tabs move with the arrow keys.
    await choose("Evidence Review");
    await expect(page.getByRole("region", { name: "Evidence Review" })).toBeFocused();
    const tabs = page.getByRole("tab");
    await page.keyboard.press("Tab");
    await expect(tabs.first()).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(tabs.nth(1)).toBeFocused();
    await expect(page.getByRole("tabpanel", { name: /^Claims to check/ })).toBeVisible();
    await page.keyboard.press("End");
    await expect(page.getByRole("tab", { name: "Activity" })).toHaveAttribute("aria-selected", "true");
    await page.getByRole("button", { name: "Back to the case" }).focus();
    await page.keyboard.press("Enter");
    await expect(tools).toBeFocused();
  });

  test("Steve lets the control with keyboard focus show through", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 960 });
    await signIn(page, "client@demo.local");
    await page.goto("/portal?matter=demo-matter-shared-001");
    const prompt = page.getByTestId("steve-prompt");
    await expect(prompt).toBeVisible();
    const dock = page.locator(".st-dock");

    // The empty space around him doesn't take clicks meant for the page.
    await page.getByRole("contentinfo").getByRole("button", { name: "Contact" }).click();
    await expect(page.getByRole("dialog", { name: "Contact us" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dock).toHaveCSS("opacity", "1");

    // Put a control right behind what he is saying, then give it focus.
    await page.keyboard.press("Tab");
    const box = (await prompt.boundingBox())!;
    await page.getByRole("button", { name: "Later events" }).evaluate((el, middle) => {
      const at = el.getBoundingClientRect();
      window.scrollBy({ top: at.top + at.height / 2 - middle, behavior: "instant" });
      el.focus({ preventScroll: true });
    }, box.y + box.height / 2);
    await expect(dock).toHaveCSS("opacity", "0");
    // He is still next in line, and comes back as soon as focus reaches him.
    await page.getByTestId("open-steve").focus();
    await expect(dock).toHaveCSS("opacity", "1");
  });

  test("moves along the timeline with arrows and clicks, and lists its events and what is left to do", async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 900 });
    await signIn(page, "client@demo.local");
    await page.goto("/portal?matter=demo-matter-shared-001");
    const path = page.getByRole("region", { name: "Timeline path" });
    await path.scrollIntoViewIfNeeded();
    const stops = path.getByRole("listitem");
    // It opens on the first event.
    await expect(stops.first().getByRole("button")).toHaveAttribute("aria-pressed", "true");
    await expect(stops.first()).toBeInViewport({ ratio: 0.95 });

    // Every event is the same distance from the next.
    const places = await stops.evaluateAll((all) => all.map((el) => (el as HTMLElement).offsetLeft));
    const gaps = places.slice(1).map((x, i) => x - places[i]);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(1);

    // The arrows reach the start, where the first of them switches off.
    const earlier = page.getByRole("button", { name: "Earlier events" });
    await expect(async () => {
      if ((await earlier.getAttribute("aria-disabled")) !== "true") await earlier.click();
      await expect(earlier).toHaveAttribute("aria-disabled", "true", { timeout: 700 });
    }).toPass();

    // From there, each click shows the next event, all the way to the end.
    const count = await stops.count();
    expect(count).toBeGreaterThan(5);
    for (let i = 0; i < count; i++) {
      // Playwright may move the page up or down to click. Only the path's own movement counts here.
      await path.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
      await expect(stops.nth(i)).toBeInViewport({ ratio: 0.95 });
      await stops.nth(i).locator(".jr-node").click();
    }
    await expect(page.getByRole("button", { name: "Later events" })).toHaveAttribute("aria-disabled", "true");

    // The list under it has every event, three at a time, and follows the path.
    const events = page.getByRole("list", { name: /^Events/ });
    const rows = events.getByRole("button");
    await expect(rows).toHaveCount(count);
    await expect(rows.last()).toHaveAttribute("aria-pressed", "true");
    await expect(rows.last()).toBeInViewport({ ratio: 0.9 });
    const short = (await events.boundingBox())!.height;
    expect(Math.round(short / (await rows.first().boundingBox())!.height)).toBe(3);
    await page.getByRole("button", { name: "Expand", exact: true }).click();
    await expect.poll(async () => (await events.boundingBox())!.height).toBeGreaterThan(short + 100);
    await rows.first().click();
    await expect(stops.first()).toBeInViewport({ ratio: 0.95 });

    // The client's own tasks sit above the facts, and what the firm does isn't listed.
    const todo = page.getByRole("list", { name: "Your tasks" });
    const facts = page.getByRole("region", { name: "Key Facts" });
    expect((await todo.boundingBox())!.y).toBeLessThan((await facts.boundingBox())!.y);
    await expect(todo.getByRole("listitem")).toHaveCount(2);
    await expect(page.getByRole("heading", { name: "Firm responsibilities" })).toHaveCount(0);
    await expect(facts.getByRole("listitem")).toHaveCount(3);

    // Closing a list leaves its button where it was pressed.
    await page.getByRole("button", { name: /^Show all \d+ facts$/ }).click();
    const fewer = facts.getByRole("button", { name: /^Show (fewer|all \d+) facts$/ });
    await expect(facts.locator("ol").getByRole("listitem").last()).toBeVisible();
    await expect.poll(() => facts.locator("ol").evaluate((el) => el.getAnimations().length)).toBe(0);
    await fewer.evaluate((el) => window.scrollBy({ top: el.getBoundingClientRect().top - 400, behavior: "instant" }));
    await fewer.click();
    await expect(facts.getByRole("listitem")).toHaveCount(3);
    expect(Math.abs((await fewer.boundingBox())!.y - 400)).toBeLessThanOrEqual(2);

    // Picking one shows its details at the timeline, and lights them up.
    const task = todo.getByRole("button").last();
    const title = await task.locator("span").innerText();
    await task.click();
    await expect(page.locator(".jr-detail h3")).toHaveText(title);
    await expect(page.locator(".jr-detail")).toBeInViewport({ ratio: 0.9 });
    await expect(page.locator(".jr-detail")).toHaveAttribute("data-called");
    await expect(stops.locator("[data-called]")).toBeInViewport();
    await rows.first().click();
    await expect(page.locator("[data-called]")).toHaveCount(0);
  });

  test("walks through Client View using the demo account", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 960 });
    await signIn(page, "client@demo.local");
    await expect(page.getByRole("heading", { name: "My Cases" })).toBeVisible();
    // Private attorney-only matter is not visible to the client
    await expect(
      page.getByText("Apex Logistics Inc. v. Meridian Supply Co.")
    ).toHaveCount(0);

    // What waits for the client is an alert in Messages, which opens the question.
    const questions = page.getByTestId("steve-panel");
    await expect(page.getByTestId("case-card").first()).toBeVisible();
    await expect(page.getByTestId("case-card").getByText(/question|Reply|Legal Team/)).toHaveCount(0);
    await page.getByRole("button", { name: /^Messages/ }).click();
    await page
      .getByRole("dialog", { name: "Messages" })
      .getByRole("button", { name: /Waiting for Your Reply|questions? for you/ })
      .first()
      .click();
    await expect(page.getByTestId("document-preview")).toBeVisible();
    await expect(questions.getByText(/Did you send the December 3 notice/)).toBeVisible();
    await page.goto("/portal");

    await page
      .getByRole("link", {
        name: "Cascadia Cloud Systems LLC v. Redwood Retail Group Inc.",
      })
      .click();
    await expect(page.getByTestId("document-preview")).toBeVisible();

    // Nothing of counsel's own work reaches the page
    await expect(page.getByText("Rejected Speculative Inference")).toHaveCount(0);
    await expect(page.getByText(/Internal counsel/i)).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Case sections" })).toHaveCount(0);

    // A quoted passage is highlighted on the real PDF page
    await page.getByRole("button", { name: /^Source 1:/ }).click();
    await expect(page.locator(".cp-pdf-highlight").first()).toBeVisible();

    // Steve asks the pending question and keeps the answer
    await page.getByTestId("open-steve").click();
    const steve = page.getByTestId("steve-panel");
    await expect(steve.getByText("Did you send the December 3 notice of breach by email or certified mail?")).toBeVisible();
    await steve.getByLabel("Your answer").fill("Sent via certified mail and email on December 3.");
    await steve.getByRole("button", { name: "Save answer" }).click();
    await expect(steve.getByText("Did you send the December 3 notice of breach by email or certified mail?")).toHaveCount(0);
    await steve.getByRole("button", { name: "Close Steve" }).click();

    // A reminder of their own, and a date for the legal team to check
    const add = async (kind: string, title: string, date: string) => {
      await page.getByRole("button", { name: "Add to timeline" }).click();
      const dialog = page.getByRole("dialog", { name: "Add to timeline" });
      await dialog.getByLabel("What are you adding?").selectOption({ label: kind });
      await dialog.getByLabel("Title").fill(title);
      await dialog.getByLabel("Date", { exact: true }).fill(date);
      await dialog.getByRole("button", { name: "Save" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByText(title).first()).toBeAttached();
    };
    await add("A reminder for me", "Client prep checklist reminder", "2027-01-20");
    await add("A date my legal team should check", "Client proposed status call", "2027-02-10");

    // Counsel's private memo is never sent to the client
    const caseRes = await page.request.get("/api/matters/demo-matter-shared-001");
    expect(caseRes.ok()).toBe(true);
    expect(await caseRes.text()).not.toContain("Confidential Case Assessment Memo");
    const { workspace } = JSON.parse(await caseRes.text());
    expect(workspace.clientStatements.at(-1)).toMatchObject({
      response: "Sent via certified mail and email on December 3.",
      status: "unverified",
    });
  });
});
