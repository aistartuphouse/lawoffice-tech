import crypto from "node:crypto";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import {
  PDFDocument, PDFName, StandardFonts, concatTransformationMatrix, drawObject, popGraphicsState, pushGraphicsState,
} from "pdf-lib";

/*
 * One case, seen by the client, the attorney who prepares a letter, the
 * paralegal who checks it, a support person who can't open it, and an
 * administrator who assigns people.
 */
const PREFIX = "e2e-review-";
const CASE = `${PREFIX}case`;
const OTHER_CASE = `${PREFIX}other`;
const PASSWORD = "SecurePass123!";

const open = () => {
  const db = new DatabaseSync(path.resolve("./data-e2e/e2e.db"));
  db.exec("PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON");
  return db;
};

function seed() {
  const db = open();
  const now = new Date().toISOString();
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = `${salt}:${crypto.scryptSync(PASSWORD, salt, 64).toString("hex")}`;
  const user = (id: string, name: string, role: string, duty: string | null = null) =>
    db
      .prepare(
        `INSERT INTO users (id, email, full_name, role, password_hash, created_at, last_login_at, staff_duty)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(PREFIX + id, `review-${id}@example.com`, name, role, hash, now, now, duty);
  try {
    // The whole suite signs in more often than one network may in ten minutes.
    db.exec("DELETE FROM auth_rate_limits");
    db.exec(`DELETE FROM assistant_state WHERE matter_id LIKE '${PREFIX}%'`);
    db.exec(`DELETE FROM matters WHERE id LIKE '${PREFIX}%'`);
    db.exec(`DELETE FROM users WHERE id LIKE '${PREFIX}%'`);
    user("client", "Tess Arden", "client");
    user("counsel", "Marcus Vale", "attorney");
    user("paralegal", "June Park", "staff", "paralegal");
    user("support", "Sol Reyes", "staff", "support");
    user("admin", "Bea Lund", "admin");
    for (const [id, title] of [[CASE, "Arden v. Meridian"], [OTHER_CASE, "Arden v. Lakeside"]]) {
      db.prepare(
        `INSERT INTO matters (id, title, client_name, client_email, opposing_party, jurisdiction, dispute_type,
           client_summary, stage, urgency, conflict_status, engagement_acknowledged, owner_user_id, created_at, updated_at)
         VALUES (?, ?, 'Tess Arden', 'review-client@example.com', 'Meridian Supply Co.', 'Washington', 'Contract Dispute',
           'Meridian stopped paying in February.', 'attorney_review', 'normal', 'clear', 1, ?, ?, ?)`
      ).run(id, title, `${PREFIX}counsel`, now, now);
      for (const who of ["client", "paralegal"]) {
        db.prepare("INSERT INTO matter_access VALUES (?, ?, 'viewer', ?)").run(id, PREFIX + who, now);
      }
    }
  } finally {
    db.close();
  }
}

/** Each person signs in once: the app limits how often one network may, and these tests share one. */
const signedIn = new Map<string, Awaited<ReturnType<BrowserContext["storageState"]>>>();

async function signIn(browser: Browser, who: string, width = 1440, height = 900, again = false): Promise<Page> {
  const known = again ? undefined : signedIn.get(who);
  const context = await browser.newContext({
    viewport: { width, height },
    baseURL: "http://127.0.0.1:3100",
    ...(known && { storageState: known }),
  });
  const page = await context.newPage();
  if (known) return page;
  await page.goto("/login", { waitUntil: "networkidle" });
  await page.locator("#auth-email").fill(`review-${who}@example.com`);
  await page.locator("#auth-password").fill(PASSWORD);
  await page.getByRole("button", { name: /Sign In to My Account/i }).click();
  await page.waitForURL(/portal/);
  signedIn.set(who, await context.storageState());
  return page;
}

type Fact = { title: string; anchor?: { pageNumber: number; matchConfidence: string } };
const readCase = async (page: Page) =>
  (await (await page.request.get(`/api/matters/${CASE}`)).json()).workspace as {
    facts: Fact[];
    analysisJob?: { running: boolean };
  };

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ playwright, browser }) => {
  const api = await playwright.request.newContext();
  await api.get("http://127.0.0.1:3100/portal");
  await api.dispose();
  seed();

  // A two-page agreement, read the way a real upload is.
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const lines of [
    ["MASTER SERVICES AGREEMENT (EXECUTED COPY)", "Effective Date: 2026-01-15. Signed and executed by /s/ Amanda Todd."],
    ["7.1 Cure Window. Prior to termination, give 10 calendar days written notice to cure.", "9.2 Governing Law. Governed by the laws of the State of Washington."],
  ]) {
    const p = pdf.addPage([612, 792]);
    lines.forEach((text, i) => p.drawText(text, { x: 50, y: 420 - i * 25, size: 11, font }));
  }
  const page = await signIn(browser, "client");
  const sent = await page.request.post(`/api/matters/${CASE}/upload`, {
    multipart: { files: { name: "Agreement.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) } },
  });
  expect(sent.status()).toBe(202);
  await expect.poll(async () => (await readCase(page)).facts.length, { timeout: 30_000 }).toBeGreaterThan(1);
  await expect.poll(async () => Boolean((await readCase(page)).analysisJob?.running), { timeout: 30_000 }).toBe(false);

  const anchor = (await readCase(page)).facts.find((f) => f.anchor?.pageNumber === 2)!.anchor!;
  const db = open();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO matter_drafts (id, matter_id, task_type, title, format_style, metadata_json, sections_json, citations_json,
       provider_used, status, created_by_user_id, visibility, created_at, updated_at)
     VALUES (?, ?, 'persuasive_demand_letter', 'Demand letter to Meridian', 'letterhead', '{}', ?, ?, 'anthropic', 'draft', ?, 'shared', ?, ?)`
  ).run(
    `${PREFIX}letter`, CASE,
    JSON.stringify([{ id: "s1", heading: "Notice", body: "The agreement requires written notice to cure. [1]" }]),
    JSON.stringify([anchor]), `${PREFIX}counsel`, now, now
  );
  db.close();
  await page.context().close();
});

test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close()));
});

test("the viewer opens on the text, a citation opens the original at the passage, and Enlarge keeps the place", async ({ browser }) => {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const page = await signIn(browser, "client", width, height);
    await page.goto(`/portal?matter=${CASE}`);
    const viewer = page.getByTestId("document-preview");
    await expect(page.getByRole("button", { name: /^Source \d+:/ }).first()).toBeVisible();
    if (width > 1000) {
      await expect(viewer.getByRole("button", { name: "Show original" })).toBeVisible();
      await expect(viewer.getByText(/7\.1 Cure Window/).first()).toBeAttached();
    }

    // The cure clause is on page 2, with page 1 still above it.
    await page.getByRole("button", { name: /^Source \d+:.*page 2/ }).first().click();
    await expect(viewer.locator(".cp-pdf-highlight").first()).toBeInViewport();
    await expect(viewer.getByRole("button", { name: "Text layer" })).toBeVisible();
    await expect(viewer.getByLabel("Page number")).toHaveValue("2");

    // One way to enlarge, by keyboard, with the same page, highlight and focus after.
    await expect(viewer.getByRole("button", { name: "Full screen" })).toHaveCount(0);
    const enlarge = viewer.getByRole("button", { name: "Enlarge" });
    const large = page.getByRole("dialog");
    // On a phone, a citation opens it large straight away.
    if (width > 1000) {
      await expect(enlarge).toHaveCount(1);
      await enlarge.focus();
      await page.keyboard.press("Enter");
    }
    await expect(large.locator(".cp-pdf-highlight").first()).toBeInViewport();
    await expect(large.getByLabel("Page number")).toHaveValue("2");
    // All of it is on the screen, and nothing on the page covers its top.
    await expect(large).toBeInViewport({ ratio: 1 });
    await large.getByRole("button", { name: "Close", exact: true }).click({ trial: true });
    await page.keyboard.press("Escape");
    await expect(large).toHaveCount(0);
    if (width > 1000) {
      await expect(enlarge).toBeFocused();
      await expect(viewer.getByLabel("Page number")).toHaveValue("2");
      await expect(viewer.locator(".cp-pdf-highlight").first()).toBeInViewport();
      await viewer.getByRole("button", { name: "Text layer" }).click();
      await expect(viewer.getByRole("button", { name: "Show original" })).toBeVisible();
    } else {
      await expect(page.getByRole("button", { name: /^Source \d+:.*page 2/ }).first()).toBeFocused();
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    ).toBe(0);
    await page.context().close();
  }
});

/** A page of solid black in JBIG2, the format many scanners save in: an MMR region in embedded segments. */
function scannedPage(size = 64) {
  // Black from edge to edge: a horizontal run on the first row, then "same as above" twice per row.
  let bits = "001" + "00110101" + "0000001111" + "0000110111" + "11".repeat(size - 1);
  bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, "0");
  const data = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const u32 = (...n: number[]) => Buffer.concat(n.map((v) => { const b = Buffer.alloc(4); b.writeUInt32BE(v); return b; }));
  const segment = (id: number, type: number, body: Buffer) =>
    Buffer.concat([u32(id), Buffer.from([type, 0, 1]), u32(body.length), body]);
  return Buffer.concat([
    segment(0, 48, Buffer.concat([u32(size, size, 0, 0), Buffer.from([0, 0, 0])])),
    segment(1, 38, Buffer.concat([u32(size, size, 0, 0), Buffer.from([0, 1]), data])),
  ]);
}

test("a scan is drawn in full in the viewer", async ({ browser }) => {
  const page = await signIn(browser, "client");
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage([612, 792]);
  const image = pdf.context.register(
    pdf.context.stream(scannedPage(), {
      Type: "XObject", Subtype: "Image", Width: 64, Height: 64, ColorSpace: "DeviceGray", BitsPerComponent: 1, Filter: "JBIG2Decode",
    })
  );
  sheet.node.setXObject(PDFName.of("Scan"), image);
  sheet.pushOperators(pushGraphicsState(), concatTransformationMatrix(612, 0, 0, 792, 0, 0), drawObject("Scan"), popGraphicsState());
  const bytes = Buffer.from(await pdf.save());
  // Shown in place of the agreement, so the case itself doesn't change.
  await page.route(/\/documents\/[^/?]+$/, (route) => route.fulfill({ body: bytes, contentType: "application/pdf" }));
  await page.goto(`/portal?matter=${CASE}`);
  const viewer = page.getByTestId("document-preview");
  await viewer.getByRole("button", { name: "Show original" }).click();
  const canvas = viewer.locator("canvas.ready").first();
  await expect(canvas).toBeVisible();
  const middle = await canvas.evaluate((c: HTMLCanvasElement) =>
    [...c.getContext("2d")!.getImageData(c.width / 2, c.height / 2, 1, 1).data]
  );
  expect(middle).toEqual([0, 0, 0, 255]);
});

test("Steve can be made larger, stays that way, and goes back", async ({ browser }) => {
  const page = await signIn(browser, "client");
  await page.goto(`/portal?matter=${CASE}`);
  const panel = page.getByTestId("steve-panel");
  const size = async () => (await panel.boundingBox())!;
  await page.getByTestId("open-steve").click();
  await page.waitForTimeout(400);
  const usual = await size();
  const grip = panel.getByRole("button", { name: /^Resize Steve/ });
  const at = (await grip.boundingBox())!;
  await page.mouse.move(at.x + 12, at.y + 12);
  await page.mouse.down();
  await page.mouse.move(at.x - 188, at.y - 28, { steps: 5 });
  await page.mouse.up();
  const larger = await size();
  expect(larger.width).toBeCloseTo(usual.width + 200, 0);
  expect(larger.height).toBeCloseTo(usual.height + 40, 0);
  // His corner stays put.
  expect(larger.x + larger.width).toBeCloseTo(usual.x + usual.width, 0);
  await grip.press("ArrowRight");
  expect((await size()).width).toBeCloseTo(usual.width + 176, 0);

  await page.reload();
  await page.getByTestId("open-steve").click();
  await page.waitForTimeout(400);
  expect((await size()).width).toBeCloseTo(usual.width + 176, 0);
  await grip.dblclick();
  expect((await size()).width).toBeCloseTo(usual.width, 0);
});

test("a question stays until it is answered, and stays with its own case", async ({ browser }) => {
  test.setTimeout(90_000);
  let page = await signIn(browser, "client");
  await page.goto(`/portal?matter=${CASE}`);
  const steve = () => page.getByTestId("open-steve");
  const panel = () => page.getByTestId("steve-panel");
  const count = async () => Number(/(\d+) waiting/.exec((await steve().getAttribute("aria-label")) ?? "")?.[1] ?? 0);
  /** The question he is asking, and how many are left. */
  const asked = () => panel().locator(".st-question h3");
  const left = async () => {
    const text = await panel().locator(".st-progress").innerText();
    return text === "Last question" ? 1 : parseInt(text, 10);
  };
  await expect.poll(count).toBeGreaterThan(0);

  // Opening and closing him isn't an answer.
  await steve().click();
  await expect(asked()).toBeVisible();
  const question = await asked().innerText();
  const before = await left();
  await panel().getByRole("button", { name: "Close Steve" }).click();
  await expect.poll(count).toBeGreaterThan(0);
  await page.reload();
  await expect.poll(count).toBeGreaterThan(0);

  // Another case of the same client has none of it.
  await page.goto(`/portal?matter=${OTHER_CASE}`);
  await expect(page.getByRole("heading", { name: "Arden v. Lakeside", level: 1 })).toBeVisible();
  await steve().click();
  await expect(panel().getByLabel("Ask Steve a question")).toBeVisible();
  await expect(panel().getByText(question)).toHaveCount(0);
  await page.goto("/");
  await expect(page.getByTestId("open-steve")).toBeVisible();
  await expect(page.getByText(question)).toHaveCount(0);

  // A new sign-in finds it waiting. The answer settles it.
  await page.context().close();
  page = await signIn(browser, "client", 1440, 900, true);
  await page.goto(`/portal?matter=${CASE}`);
  await expect.poll(count).toBeGreaterThan(0);
  await steve().click();
  await expect(asked()).toHaveText(question);
  expect(await left()).toBe(before);
  await panel().getByLabel("Your answer").fill("Yes, by email in February.");
  await panel().getByRole("button", { name: "Save answer" }).click();
  // The next one comes up by itself, ready to be answered, and stays.
  await expect(asked()).not.toHaveText(question);
  await expect(panel().locator(".st-progress")).toHaveText(/^Saved\. /);
  await expect(panel().getByLabel("Your answer")).toBeFocused();
  await expect(panel().getByText(/Your legal team can read it|I save your words/)).toHaveCount(0);
  const next = await asked().innerText();
  await panel().getByLabel("Ask Steve a question").fill("Which files are on this case?");
  await panel().getByRole("button", { name: "Send" }).click();
  await expect(panel().locator("article.steve").last()).toBeVisible();
  await expect(asked()).toHaveText(next);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Arden v. Meridian", level: 1 })).toBeVisible();
  await steve().click();
  await expect(asked()).toBeVisible();
  await expect(asked()).not.toHaveText(question);
  expect(await left()).toBe(before - 1);
  await page.context().close();

  // The attorney reads it in a popup, without leaving the case.
  const counsel = await signIn(browser, "counsel");
  await counsel.goto(`/portal?matter=${CASE}`);
  await counsel.getByRole("button", { name: "Read answers" }).click();
  const answers = counsel.getByRole("dialog", { name: "Client answers" });
  await expect(answers.getByRole("listitem").first()).toContainText("Yes, by email in February.");
  await answers.getByRole("button", { name: "Mark complete" }).click();
  await expect(answers).toHaveCount(0);
  await expect(counsel.getByRole("button", { name: "Read answers" })).toHaveCount(0);
  await expect(counsel.getByRole("heading", { name: "Reviews and requests" })).toBeVisible();
});

test("the client's page shows their own work, and an estimate made without an attorney", async ({ browser }) => {
  const page = await signIn(browser, "client");
  await page.goto(`/portal?matter=${CASE}`);
  const strength = page.getByRole("region", { name: "Case Strength" });
  // All three are always there.
  await expect(strength.getByRole("listitem").filter({ hasText: /^Backed/ })).toBeVisible();
  await expect(strength.getByRole("listitem").filter({ hasText: /^Partly backed/ })).toBeVisible();
  await expect(strength.getByRole("listitem").filter({ hasText: /^Not backed yet\s*0$/ })).toBeVisible();
  await expect(strength.getByText(/matching passage|does not predict/)).toHaveCount(0);

  // Closing the summary brings the reader back up with it, to the button that opens it.
  await page.getByRole("button", { name: "Read the full summary" }).click();
  const less = page.getByRole("button", { name: "Show less" });
  await less.scrollIntoViewIfNeeded();
  await less.click();
  const more = page.getByRole("button", { name: "Read the full summary" });
  await expect(page.locator(".cw-summary > div")).toHaveCount(1);
  await expect(more).toBeInViewport({ ratio: 1 });

  await expect(page.getByRole("heading", { name: "Likelihood of Success" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Firm responsibilities" })).toHaveCount(0);
  const likelihood = page.getByRole("region", { name: "Likelihood of Success" });
  await expect(likelihood.getByRole("meter")).toHaveAttribute("aria-valuenow", /^\d+$/);
  await expect(likelihood.getByText("Steve's estimate from the files so far, not legal advice")).toBeVisible();
  await expect(likelihood.getByText(/Awaiting review|weighed both sides|separate from Case Strength/)).toHaveCount(0);
  await likelihood.getByRole("button", { name: "Ask Steve how to increase it" }).click();
  await expect(page.getByText("How can I increase my likelihood of success?")).toBeVisible();
  await expect(page.getByText(/you have an active contract with a cure notice/).last()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText(/MAT-\d+/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Mark as done" })).toHaveCount(0);
  await expect(page.getByText("Demand letter to Meridian")).toHaveCount(0);

  // The plans, with what is included and what paying doesn't do.
  await page.getByRole("button", { name: "Hire Attorney" }).click();
  const hire = page.getByRole("dialog");
  for (const text of ["Attorney Assistance", "Full Representation"]) await expect(hire.getByText(text).first()).toBeVisible();
  for (const price of ["$295", "$395", "$495"]) await expect(hire.getByText(price, { exact: true })).toBeVisible();
  await expect(hire.getByText(/does not make anyone your attorney/)).toBeVisible();
  // Nobody has to look for the way on, and it needs a clear yes first.
  await expect(hire.getByRole("button", { name: "Continue" })).toBeInViewport({ ratio: 1 });
  await expect(hire.getByRole("button", { name: "Continue" })).toBeDisabled();
  await page.keyboard.press("Escape");

  // Contact already knows who they are.
  await page.getByRole("contentinfo").getByRole("button", { name: "Contact" }).click();
  const contact = page.getByRole("dialog", { name: "Contact us" });
  await expect(contact.getByLabel("Your name")).toHaveValue("Tess Arden");
  await expect(contact.getByLabel("Email")).toHaveValue("review-client@example.com");
  await expect(contact.getByRole("link", { name: "admin@lawoffice.tech" })).toBeVisible();
  await contact.getByLabel("Message").fill("I have a question about my plan.");
  await contact.getByRole("button", { name: "Send message" }).click();
  // Mail is off here, and it says so.
  await expect(contact.getByText(/The email copy didn't go out/)).toBeVisible();
});

test("a letter is checked by one person and approved by another before the client sees it", async ({ browser }) => {
  test.setTimeout(90_000);
  const counsel = await signIn(browser, "counsel");
  const openLetter = async (page: Page) => {
    await page.goto(`/portal?matter=${CASE}`);
    await page.getByRole("button", { name: "Attorney Tools", exact: true }).click();
    await page.getByRole("menuitem", { name: "Drafting" }).click();
    await page.getByRole("button", { name: /Demand letter to Meridian/ }).click();
    return page.getByRole("region", { name: "Review steps" });
  };
  const mine = await openLetter(counsel);
  await expect(mine.getByText(/someone else on the case has to verify it/)).toBeVisible();

  const paralegal = await signIn(browser, "paralegal");
  const steps = await openLetter(paralegal);
  await steps.getByRole("button", { name: "Verify this version" }).click();
  const save = steps.getByRole("button", { name: "Mark Human-verified" });
  for (const box of await steps.locator("fieldset").last().getByRole("checkbox").all()) await box.check();
  // Not until the source has been looked at.
  await expect(save).toBeDisabled();
  await steps.getByRole("button", { name: /Agreement\.pdf, page 2/ }).click();
  await expect(paralegal.locator(".cp-pdf-highlight").first()).toBeVisible();
  await steps.getByRole("checkbox", { name: "Source 1 is right" }).check();
  await save.click();
  await expect(steps.getByText(/June Park, .*1 source/)).toBeVisible();
  await expect(steps.getByText("An attorney has to approve this.")).toBeVisible();

  const approval = await openLetter(counsel);
  await approval.getByRole("button", { name: "Approve", exact: true }).click();
  await approval.getByRole("alertdialog").getByRole("button", { name: "Approve" }).click();
  await expect(approval.getByRole("button", { name: "Record filing or sending" })).toBeVisible();

  const client = await signIn(browser, "client");
  await client.goto(`/portal?matter=${CASE}`);
  await client.getByRole("button", { name: "Open File Index" }).click();
  const index = client.getByRole("dialog", { name: "File Index" });
  await expect(index.getByRole("heading", { name: "From your legal team" })).toBeVisible();
  await expect(index.getByRole("button", { name: "Demand letter to Meridian" })).toBeVisible();
});

test("an administrator assigns support, who sees who is on the case and nothing in it", async ({ browser }) => {
  const admin = await signIn(browser, "admin");
  await admin.goto("/portal");
  await admin.getByRole("button", { name: "Admin Tools" }).click();
  await admin.getByRole("menuitem", { name: "All Cases" }).click();
  await admin.getByRole("searchbox").fill("Arden v. Meridian");
  await expect(admin.getByText("1–1 of 1 case")).toBeVisible();
  await admin.getByRole("button", { name: "Attorney", exact: true }).click();
  await expect(admin.getByRole("columnheader", { name: "Attorney" })).toHaveAttribute("aria-sort", "ascending");
  await admin.getByRole("button", { name: "Reassign Arden v. Meridian" }).click();
  const dialog = admin.getByRole("dialog", { name: "Reassign case" });
  await dialog.getByLabel("Support person").selectOption({ label: "Sol Reyes" });
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(admin.getByText(/^The people on Arden v\. Meridian.* were changed\.$/)).toBeVisible();
  await expect(admin.getByRole("cell", { name: "Sol Reyes" })).toBeVisible();

  const desk = await signIn(browser, "support", 390, 844);
  await desk.goto("/portal");
  await expect(desk.getByRole("heading", { name: "Contact requests" })).toBeVisible();
  await expect(desk.getByTestId("open-steve")).toHaveCount(0);
  await expect(desk.getByRole("link", { name: "Start New Case" })).toHaveCount(0);
  await desk.getByRole("button", { name: "Assigned cases" }).click();
  await expect(desk.getByText("Arden v. Meridian")).toBeVisible();
  await expect(desk.getByText("Marcus Vale")).toBeVisible();
  await expect(desk.getByRole("link", { name: /View case/ })).toHaveCount(0);
  expect(await desk.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  expect((await desk.request.get(`/api/matters/${CASE}`)).status()).toBe(403);
  await desk.goto(`/portal?matter=${CASE}`);
  await expect(desk.getByText("Meridian stopped paying")).toHaveCount(0);
});
