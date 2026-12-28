import { expect, test } from "@playwright/test";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PDFDocument, StandardFonts } from "pdf-lib";

const ARTIFACT_DIR = path.resolve("./test-results");

test.describe("lawoffice.tech Auth, Dashboard & Contract-Dispute Workspace E2E", () => {
  test("Marketing site loads at /, unauthenticated /portal redirects to /login; Attorney signs in (self-registration is client-only), creates a case, inspects dark-themed workspace quotes, and approves facts", async ({
    page,
  }) => {
    fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto("/");
    await expect(page.getByRole("link", { name: /Start Your Case/i }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /^Sign In$/i }).first()).toBeVisible();

    await page.goto("/portal");

    // Redirected to /login; no quick demo buttons present
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByText("Sign In to My Account")).toBeVisible();
    await expect(page.getByText(/Quick Evaluation Sign-In/i)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Attorney Demo/i })).toHaveCount(0);

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "login_page.png"),
      fullPage: false,
    });

    // Verify self-registration has no role selector and rejects privileged role escalation
    await page.getByRole("button", { name: /Create Account/i }).click();
    await expect(page.locator("#auth-fullname")).toBeVisible();
    await expect(page.locator("#auth-role")).toHaveCount(0);

    const escalationRes = await page.request.post("/api/auth/register", {
      data: {
        email: `escalate.${Date.now()}@example.com`,
        fullName: "Unauthorized Escalation",
        password: "SecurePass123!",
        role: "attorney",
      },
    });
    expect(escalationRes.status()).toBe(403);

    // Provision an attorney account directly in the server DB and sign in
    const attorneyEmail = `attorney.${Date.now()}@example.com`;
    const salt = crypto.randomBytes(16).toString("hex");
    const derived = crypto.scryptSync("SecurePass123!", salt, 64).toString("hex");
    const e2eDb = new DatabaseSync(path.resolve("./data-e2e/e2e.db"));
    try {
      e2eDb
        .prepare(
          `INSERT INTO users (
            id, email, full_name, role, organization, password_hash,
            password_algo, is_active, failed_attempts, created_at
          ) VALUES (?, ?, ?, 'attorney', ?, ?, 'scrypt-v1', 1, 0, ?)`
        )
        .run(
          crypto.randomUUID(),
          attorneyEmail,
          "Amanda Todd",
          "Pinnacle Law PLLC",
          `${salt}:${derived}`,
          new Date().toISOString()
        );
    } finally {
      e2eDb.close();
    }

    await page.getByRole("button", { name: "Sign In", exact: true }).click();
    await page.locator("#auth-email").fill(attorneyEmail);
    await page.locator("#auth-password").fill("SecurePass123!");
    await page.getByRole("button", { name: /Sign In to My Account/i }).click();

    await expect(page).toHaveURL("http://127.0.0.1:3100/portal");
    await expect(page.getByRole("heading", { name: "My Clients" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "No clients yet" })).toBeVisible();

    // Signed-in attorneys visiting /attorney are redirected into their live /portal Attorney View
    await page.goto("/attorney");
    await expect(page).toHaveURL("http://127.0.0.1:3100/portal");

    // Header account trigger keeps only the avatar/chevron (no name or role tag)
    const accountTrigger = page.getByTestId("account-portal-trigger");
    await expect(accountTrigger).toBeVisible();
    await expect(accountTrigger).not.toContainText("Amanda Todd");
    await expect(accountTrigger).not.toContainText(/attorney|client|staff/i);

    // Header should not contain old nav switcher, Samples, or DETERMINISTIC button
    await expect(page.locator("header nav")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Samples/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /DETERMINISTIC/i })).toHaveCount(0);

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "dashboard_attorney.png"),
      fullPage: false,
    });

    // Click Start New Case
    await page.getByRole("link", { name: /Start New Case/i }).first().click();
    await expect(
      page.getByRole("heading", { name: "Start a New Case" })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Prefill Sample Folder/i })
    ).toHaveCount(0);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ja-pw-attorney-"));
    const msaPath = path.join(tmpDir, "01_Apex_Agreement_Executed.pdf");
    const ledgerPath = path.join(tmpDir, "02_Invoice_Ledger.csv");

    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const p1 = pdf.addPage([612, 792]);
    p1.drawText("MASTER SERVICES AGREEMENT (EXECUTED COPY)", { x: 50, y: 720, size: 12, font });
    p1.drawText("Effective Date: 2026-01-15. Signed and executed by /s/ Amanda Todd.", { x: 50, y: 695, size: 11, font });
    const p2 = pdf.addPage([612, 792]);
    p2.drawText("7.1 Cure Window. Prior to termination, give 10 calendar days written notice to cure.", { x: 50, y: 720, size: 11, font });
    p2.drawText("9.2 Governing Law. Governed by the laws of the State of Washington.", { x: 50, y: 695, size: 11, font });
    const pdfBytes = Buffer.from(await pdf.save());
    fs.writeFileSync(msaPath, pdfBytes);

    fs.writeFileSync(
      ledgerPath,
      [
        "Date,RecordType,Reference,Description,Amount",
        "2026-02-01,Invoice,INV-201,Initial Fleet Integration,$15000.00",
        "2026-02-18,Invoice,INV-202,Final Go-Live Balance,$9500.00",
      ].join("\n"),
      "utf8"
    );

    try {
      await page
        .locator('input[type="file"]')
        .first()
        .setInputFiles([msaPath, ledgerPath]);
      // Attorneys default to creating on behalf of a client with blank client fields.
      // Leave opposing party blank so AI auto-identifies it after scanning.
      await expect(page.locator("#intake-client-name")).toHaveValue("");
      await expect(page.locator("#intake-client-email")).toHaveValue("");
      await page.locator("#intake-client-name").fill("Apex Logistics Inc.");
      await page.locator("#intake-client-email").fill("ops@apex.example");

      await page
        .getByRole("button", { name: /^Create Case$/i })
        .click();

      // Lands on the case page right away; the documents are read in the background.
      await expect(page.getByRole("heading", { name: "Reviews and requests" })).toBeVisible({ timeout: 10_000 });
      await expect(page.getByText(/Reading the documents/i)).toHaveCount(0, { timeout: 30_000 });

      // The other side was found in the documents, and the case is named after both.
      await expect(
        page.getByRole("heading", { name: "Apex Logistics Inc. v. Meridian Supply Co.", level: 1 })
      ).toBeVisible();
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, "new_case_complete.png"),
        fullPage: false,
      });

      // A source opens on its page of the real PDF, beside the evidence.
      await page.getByRole("button", { name: "More", exact: true }).click();
      await page.getByRole("menuitem", { name: "Evidence Review" }).click();
      await page.getByRole("button", { name: "01_Apex_Agreement_Executed.pdf, page 2" }).first().click();
      const viewer = page.getByTestId("document-preview");
      await expect(viewer.locator(".cp-pdf-highlight").first()).toBeVisible();
      await expect(viewer.getByLabel("Page number")).toHaveValue("2");

      // Pages follow one another in a single scroll, and the page number keeps up.
      const pages = viewer.getByRole("region", { name: "Document pages" });
      await pages.evaluate((el) => el.scrollTo(0, 0));
      await expect(viewer.getByLabel("Page number")).toHaveValue("1");
      await pages.hover();
      await page.mouse.wheel(0, 5000);
      await expect(viewer.getByLabel("Page number")).not.toHaveValue("1");

      // The viewer collapses out of the way, and a source brings it back.
      await viewer.getByRole("button", { name: "Collapse" }).click();
      const show = page.getByRole("button", { name: "Show document" });
      await expect(show).toBeFocused();
      await expect(page.locator(".cv-fold")).toHaveAttribute("inert", "");
      await show.click();
      await expect(viewer.getByRole("button", { name: "Collapse" })).toBeFocused();
      await viewer.getByRole("button", { name: "Collapse" }).click();
      await page.getByRole("button", { name: "01_Apex_Agreement_Executed.pdf, page 2" }).first().click();
      await expect(viewer.locator(".cp-pdf-highlight").first()).toBeInViewport();

      const toReview = page.locator(".ev-list > li");
      const before = await toReview.count();
      await page.getByRole("button", { name: "Approve", exact: true }).first().click();
      await expect(toReview).toHaveCount(before - 1);

      // Counsel sees leverage and risks.
      await page.getByRole("tab", { name: /Leverage and risks/ }).click();
      await expect(page.getByText(/Signed Master Services Agreement on record/)).toBeVisible();
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, "attorney_workspace_apex.png"),
        fullPage: false,
      });

      // The original comes back byte for byte.
      const origHref = await viewer
        .getByRole("link", { name: "Download 01_Apex_Agreement_Executed.pdf" })
        .getAttribute("href");
      expect(origHref).toContain("version=original");
      const origRes = await page.request.get(origHref!);
      expect(origRes.status()).toBe(200);
      expect(await origRes.body()).toEqual(pdfBytes);

      // A new deadline joins the timeline and the calendar.
      await page.getByRole("button", { name: "Back to the case" }).click();
      await page.getByRole("button", { name: "Add to timeline" }).click();
      const editor = page.getByRole("dialog", { name: "Add to timeline" });
      await editor.getByLabel("What are you adding?").selectOption({ label: "A case deadline or court date" });
      await editor.getByLabel("Title").fill("Mediation Brief Due");
      await editor.getByLabel("Date", { exact: true }).fill("2027-06-10");
      await editor.getByRole("button", { name: "Save" }).click();
      await expect(page.getByText("Mediation Brief Due").first()).toBeVisible();
      await page.getByRole("button", { name: "Calendar" }).click();
      const calendar = page.getByRole("dialog", { name: "Calendar" });
      await calendar.getByRole("button", { name: /^Agenda$/i }).click();
      await expect(calendar.getByText("Mediation Brief Due", { exact: true }).first()).toBeVisible();
      await page.keyboard.press("Escape");

      // Steve answers from the record.
      await page.getByTestId("open-steve").click();
      const steve = page.getByTestId("steve-panel");
      await steve.getByLabel("Ask Steve a question").fill("What does the contract require?");
      await steve.getByRole("button", { name: "Send", exact: true }).click();
      await expect(steve.getByText(/active contract with a cure notice requirement/i)).toBeVisible({
        timeout: 15_000,
      });
      await steve.getByRole("button", { name: "Close Steve" }).click();

      await page.getByRole("button", { name: "Open File Index" }).click();
      const index = page.getByRole("dialog", { name: "File Index" });
      await expect(index.getByRole("button", { name: "01_Apex_Agreement_Executed.pdf" })).toBeVisible();
      await expect(index.getByRole("button", { name: "02_Invoice_Ledger.csv" })).toBeVisible();
      await page.keyboard.press("Escape");

      // The case has no client account, so there is an alert about it
      await page.getByRole("link", { name: /go to Attorney Dashboard/ }).click();
      await expect(page.getByRole("heading", { name: "My Clients" })).toBeVisible();
      await page.getByRole("button", { name: /^Messages/ }).click();
      const messages = page.getByRole("dialog", { name: "Messages" });
      await expect(messages.getByRole("button", { name: /No client account yet/ })).toBeVisible();
      await page.keyboard.press("Escape");

      await page.getByTestId("account-portal-trigger").click();
      await page.getByRole("menuitem", { name: "Account Settings" }).click();
      await expect(page.getByRole("heading", { name: "Account Settings" })).toBeVisible();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("New client registers, lands on Dashboard, creates a simple case with uploaded files, and verifies cross-matter isolation", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto("/login", { waitUntil: "networkidle" });

    // Register a brand new client account
    await page.getByRole("button", { name: /Create Account/i }).click();
    await expect(page.locator("#auth-fullname")).toBeVisible();
    const uniqueEmail = `client.${Date.now()}@example.com`;
    await page.locator("#auth-fullname").fill("Dana Lin");
    await page.locator("#auth-org").fill("Cascadia Cloud Systems LLC");
    await page.locator("#auth-email").fill(uniqueEmail);
    await page.locator("#auth-password").fill("SecurePass123!");
    await page.getByRole("button", { name: /Create My Account/i }).click();

    await expect(
      page.getByRole("heading", { name: "Welcome, Dana" })
    ).toBeVisible();

    // Start New Case from Dashboard
    await page.getByRole("button", { name: /Start Your First Case/i }).click();
    await expect(
      page.getByRole("heading", { name: "Start a New Case" })
    ).toBeVisible();

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ja-pw-upload-"));
    const contractPath = path.join(tmpDir, "SaaS_Agreement.txt");
    const invoicePath = path.join(tmpDir, "Invoice_Ledger.csv");
    fs.writeFileSync(
      contractPath,
      [
        "SAAS IMPLEMENTATION AGREEMENT",
        "Effective as of 2026-01-10. Executed and signed by /s/ Dana Lin (Cascadia Cloud Systems LLC) and /s/ Sam Patel (Redwood Retail Group Inc.).",
        "8.1 Notice and Cure. Before terminating, written notice of material breach and 15 calendar days to cure is required.",
        "10.1 Governing Law. Governed by the laws of the State of California.",
      ].join("\n"),
      "utf8"
    );
    fs.writeFileSync(
      invoicePath,
      [
        "Date,RecordType,Reference,Description,Amount",
        "2026-02-01,Invoice,INV-101,Milestone 1 Implementation,$20000.00",
        "2026-02-20,Invoice,INV-102,Milestone 2 POS Integration,$18000.00",
      ].join("\n"),
      "utf8"
    );

    try {
      await page
        .locator('input[type="file"]')
        .first()
        .setInputFiles([contractPath, invoicePath]);
      await expect(page.locator("#intake-client-name")).toHaveValue(
        "Cascadia Cloud Systems LLC"
      );
      await expect(page.locator("#intake-client-email")).toHaveValue(uniqueEmail);
      await page
        .getByLabel("Other side (optional)")
        .fill("Redwood Retail Group Inc.");

      await page
        .getByRole("button", { name: /^Create Case$/i })
        .click();

      await expect(page.getByRole("banner").getByRole("link", { name: "My Cases" })).toBeVisible({
        timeout: 10_000,
      });
      await expect(page.getByText(/reading your documents/i)).toHaveCount(0, {
        timeout: 30_000,
      });

      // The AI strategy plan is attorney-only: not on the page, and not in any API response.
      await expect(page.getByText(/Action Plan/i)).toHaveCount(0);
      await expect(page.getByTestId("document-preview")).toBeVisible();
      const listRes = await page.request.get("/api/matters");
      const { matters } = await listRes.json();
      expect(matters).toHaveLength(1);
      expect(matters[0].matter.legalPlan).toBeUndefined();
      const matterId: string = matters[0].matter.id;
      const wsRes = await page.request.get(`/api/matters/${matterId}`);
      const { workspace } = await wsRes.json();
      expect(workspace.matter.legalPlan).toBeUndefined();
      expect(workspace.metrics.coverage.parsedOk).toBe(2);

      // An uploaded HTML file must never be served as a page in the app's origin.
      const uploadRes = await page.request.post(`/api/matters/${matterId}/upload`, {
        multipart: {
          files: {
            name: "evidence.html",
            mimeType: "text/html",
            buffer: Buffer.from("<script>alert(document.cookie)</script>", "utf8"),
          },
        },
      });
      expect(uploadRes.status()).toBe(202);
      const htmlDoc = (await uploadRes.json()).workspace.documents.find(
        (d: { filename: string }) => d.filename === "evidence.html"
      );
      const htmlRes = await page.request.get(
        `/api/matters/${matterId}/documents/${htmlDoc.id}?version=original`
      );
      expect(htmlRes.status()).toBe(200);
      expect(htmlRes.headers()["content-type"]).toBe("application/octet-stream");
      expect(htmlRes.headers()["content-disposition"]).toMatch(/^attachment;/);
      expect(htmlRes.headers()["x-content-type-options"]).toBe("nosniff");

      // Oversized files are refused before they are archived.
      const bigRes = await page.request.post(`/api/matters/${matterId}/upload`, {
        multipart: {
          files: {
            name: "huge_scan.pdf",
            mimeType: "application/pdf",
            buffer: Buffer.alloc(2 * 1024 * 1024, 0x20),
          },
        },
      });
      expect(bigRes.status()).toBe(413);
      expect((await bigRes.json()).error).toMatch(/1 MB per-file limit/);

      // Verify client cannot call Northgate sample endpoint (cross-matter role isolation)
      const forbiddenRes = await page.request.post("/api/samples", {
        data: { sampleKey: "northgate" },
      });
      expect(forbiddenRes.status()).toBe(403);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("Visitor launches /, completes /start guided funnel with account creation and upload, and enters /portal workspace", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto("/");

    // Click Start Your Case CTA from the marketing landing page
    await page.getByRole("link", { name: /Start Your Case/i }).first().click();
    await expect(page).toHaveURL(/\/start$/);
    await expect(page.getByText(/A few things you should know\./i)).toBeVisible();

    // Step 0: Disclosures
    const checks = page.locator('input[type="checkbox"]');
    for (let i = 0; i < 3; i++) {
      await checks.nth(i).check();
    }
    await page.getByRole("button", { name: /I understand, continue/i }).click();

    // Step 1: Issue type
    await page.getByRole("button", { name: /Contract or business dispute/i }).click();
    await page.getByRole("button", { name: /^Continue$/i }).click();

    // Step 2: Location
    await page.locator("#state").selectOption("Washington");
    await page.getByRole("button", { name: /^Continue$/i }).click();

    // Step 3: Individual or business
    await page.getByRole("button", { name: /^Business/i }).click();
    await page.getByRole("button", { name: /^Continue$/i }).click();

    // Step 4: Representation
    await page.getByRole("button", { name: /^No\b/i }).click();
    await page.getByRole("button", { name: /^Continue$/i }).click();

    // Step 5: Lawsuit filed
    await page.getByRole("button", { name: /^No\b/i }).click();
    await page.getByRole("button", { name: /^Continue$/i }).click();

    // Step 6: Deadlines
    await page.getByRole("button", { name: /^No\b/i }).click();
    await page.getByRole("button", { name: /^Continue$/i }).click();

    // Step 7: Upload a real file
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ja-pw-start-"));
    const agreementPath = path.join(tmpDir, "Vendor_Contract.txt");
    fs.writeFileSync(
      agreementPath,
      "MASTER VENDOR AGREEMENT\nEffective Date: 2026-03-01.\nSection 4.1 Payment due within 30 days of invoice.",
      "utf8"
    );

    try {
      await page.locator('input[type="file"]').setInputFiles(agreementPath);
      await expect(page.getByText("Vendor_Contract.txt")).toBeVisible();
      await page.getByRole("button", { name: /Continue with 1 file/i }).click();

      // Step 8: Story
      await page.locator("#opposingParty").fill("Northline Supply Co.");
      await page
        .locator("#story")
        .fill("Vendor delivered nonconforming goods and refused our refund request.");
      await page.getByRole("button", { name: /^Continue$/i }).click();

      // Step 9: Create account
      const email = `start.${Date.now()}@example.com`;
      await page.locator("#accName").fill("Taylor Brooks");
      await page.locator("#accOrg").fill("Brooks Studio LLC");
      await page.locator("#accEmail").fill(email);
      await page.locator("#accPass").fill("SecurePass123!");
      await page.locator("#accPass2").fill("SecurePass123!");
      await page.getByRole("button", { name: /Create account & workspace/i }).click();

      // Step 10: Done -> Open my workspace
      await expect(page.getByText(/Your case has a home now\./i)).toBeVisible({
        timeout: 15_000,
      });
      await page.getByRole("link", { name: /Open my workspace/i }).click();

      // Verify user lands in the authenticated My work workspace with their matter
      await expect(page).toHaveURL(/\/portal\?matter=/);
      await expect(
        page.getByRole("banner").getByRole("link", { name: "My Cases" })
      ).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText(/Brooks Studio LLC/i).first()).toBeVisible();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
