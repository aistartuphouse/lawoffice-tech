import { expect, test } from "@playwright/test";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PDFDocument, StandardFonts } from "pdf-lib";

const ARTIFACT_DIR = path.resolve("./test-results");

test.describe("JusticeAmplified Auth, Dashboard & Contract-Dispute Workspace E2E", () => {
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
    await expect(page.getByText("Sign In to Workspace")).toBeVisible();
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

    await page.getByRole("button", { name: /Sign In$/i }).click();
    await page.locator("#auth-email").fill(attorneyEmail);
    await page.locator("#auth-password").fill("SecurePass123!");
    await page.getByRole("button", { name: /Sign In to Workspace/i }).click();

    await expect(page).toHaveURL("http://127.0.0.1:3100/portal");
    await expect(
      page.getByRole("heading", { name: "Welcome back, Amanda Todd" })
    ).toBeVisible();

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
    await page.getByRole("button", { name: /Start New Case/i }).first().click();
    await expect(
      page.getByText(/Start a New Case — Drop Your Files & Folders/i)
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
        .getByRole("button", { name: /Scan Files & Build Attorney Brief/i })
        .click();

      // Lands on the case page right away; wait for workspace mount before waiting for job completion.
      await expect(page.getByText("Ingestion Coverage")).toBeVisible({ timeout: 10_000 });
      await expect(page.getByText(/Apex Logistics Inc\./i).first()).toBeVisible();
      await expect(page.getByText(/ops@apex\.example/i)).toBeVisible();
      await expect(page.getByText(/AI analysis in progress/i)).toHaveCount(0, {
        timeout: 30_000,
      });

      // Opposing party was auto-populated by AI after scan, and user can confirm it.
      await expect(page.getByText(/Opposing:\s*Meridian Supply Co\./i)).toBeVisible();
      await page.getByRole("button", { name: "Confirm" }).click();
      await expect(page.getByText(/Confirmed by Amanda Todd/i)).toBeVisible();

      await page.screenshot({
        path: path.join(ARTIFACT_DIR, "new_case_complete.png"),
        fullPage: false,
      });

      // Verify split-pane dark-themed AttorneyWorkspace & SourceViewer
      await expect(page.getByText("2 / 2 readable")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText(/anchored/i)).toBeVisible();

      // Click Page 2 quote chip -> should scroll PDF & highlight in right-hand Text Layer
      const quoteChip = page
        .getByRole("button", { name: /01_Apex_Agreement_Executed\.pdf · p\.2/i })
        .first();
      await quoteChip.click();

      await expect(page.locator('[data-synchronized-row="1"]')).toBeVisible();
      await expect(page.locator('[data-pdf-page="1"]')).toBeVisible();
      await expect(page.locator('[data-pdf-page="2"]')).toBeAttached();
      await expect(page.getByTestId("source-text-layer")).toBeVisible();
      await expect(page.locator('[data-text-page="1"]')).toBeAttached();
      await expect(page.locator('[data-text-page="2"]')).toBeAttached();
      await expect(page.getByText(/Anchored Quote .* · Page 2:/i)).toBeVisible();
      await expect(page.locator("mark.ja-quote-highlight")).toBeVisible();

      await page.waitForTimeout(400);
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, "attorney_workspace_apex.png"),
        fullPage: false,
      });

      // Toggle Text Layer OFF and back ON
      const textToggle = page.getByRole("button", { name: /Text Layer/i });
      await textToggle.click();
      await expect(page.getByTestId("source-text-layer")).toHaveCount(0);
      await textToggle.click();
      await expect(page.getByTestId("source-text-layer")).toBeVisible();

      // Verify immutable Original download endpoint returns exact PDF bytes
      const origHref = await page
        .getByRole("link", { name: /^Original$/i })
        .first()
        .getAttribute("href");
      expect(origHref).toContain("version=original");
      const origRes = await page.request.get(origHref!);
      expect(origRes.status()).toBe(200);
      expect(await origRes.body()).toEqual(pdfBytes);

      // Approve first fact and verify approval counter updates
      const approveBtn = page.getByRole("button", { name: "Approve" }).first();
      await approveBtn.click();
      await expect(page.getByText(/1 \/ \d+ reviewed/)).toBeVisible();

      // Switch to Action Plan tab and verify AI legal strategy steps render
      await page.getByRole("button", { name: /Action Plan \(2\)/i }).click();
      await expect(
        page.getByText(/Winning Case Strategy & Path to Prevail/i)
      ).toBeVisible();
      await expect(
        page.getByText(/Transmit Formal Written Cure Notice/i)
      ).toBeVisible();

      // Switch to Next Legal Steps, Case Timeline, Dates & Deadlines, and Calendar tabs
      await page.getByRole("button", { name: /Next Legal Steps/i }).click();
      await expect(page.getByText(/Recommended Next Legal Steps for Client/i)).toBeVisible();
      await expect(page.getByText(/AI Recommended/i)).toBeVisible();
      await page.getByRole("button", { name: /Refresh AI Steps/i }).click();
      await expect(
        page.getByText(/Send formal 10-day written cure notice to Meridian Supply Co\./i)
      ).toBeVisible();

      await page.getByRole("button", { name: /Case Timeline/i }).click();
      await expect(page.getByText(/Chronological Event Sequence/i)).toBeVisible();

      await page.getByRole("button", { name: /Dates & Deadlines/i }).click();
      await page.getByRole("button", { name: /Add Deadline/i }).click();
      await page.getByPlaceholder(/Response to Demand Letter Due/i).fill("Mediation Brief Due");
      await page.locator('input[type="date"]').fill("2026-06-10");
      await page.getByRole("button", { name: /Save Deadline/i }).click();
      await expect(page.getByText("Mediation Brief Due")).toBeVisible();

      await page.getByRole("button", { name: /^Calendar$/i }).click();
      await expect(page.getByRole("group", { name: /Calendar view mode/i })).toBeVisible();
      await page.getByRole("button", { name: /^Agenda$/i }).click();
      await expect(page.getByText("Mediation Brief Due", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: /^Year$/i }).click();
      await page.getByRole("button", { name: /^Month$/i }).click();

      // Open Case Assistant Chat Box and send a message
      await page.getByTestId("open-case-chat").click();
      await expect(page.getByTestId("case-chat-panel")).toBeVisible();
      await page.getByLabel(/Message case assistant/i).fill("What does the contract require?");
      await page.getByRole("button", { name: /Send message/i }).click();
      await expect(page.getByText(/active contract with a cure notice requirement/i)).toBeVisible({
        timeout: 15_000,
      });
      await page.getByRole("button", { name: /Close chat/i }).click();

      // Open File Index modal, check top upload box & Original Archived note, then close
      await page.getByRole("button", { name: /File Index \(2\)/i }).click();
      await expect(page.getByRole("dialog", { name: /File Index/i })).toBeVisible();
      await expect(page.getByText(/Upload Additional Files/i)).toBeVisible();
      await expect(page.getByText("01_Apex_Agreement_Executed.pdf").first()).toBeVisible();
      await expect(page.getByText(/Original archived/i).first()).toBeVisible();
      await page.getByRole("button", { name: /Close file index/i }).click();

      // Return to Dashboard using inline Back to Dashboard button in Executive Bar
      await page.getByRole("button", { name: /Back to Dashboard/i }).click();
      await expect(
        page.getByRole("heading", { name: "Welcome back, Amanda Todd" })
      ).toBeVisible();

      // Open Account & Site Settings Portal from profile picture trigger and verify controls
      await page.getByTestId("account-portal-trigger").click();
      await expect(
        page.getByRole("heading", { name: /Account & Site Settings/i })
      ).toBeVisible();
      await page.getByRole("button", { name: /Close settings/i }).click();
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
    await page.getByRole("button", { name: /Create Account & Enter/i }).click();

    await expect(
      page.getByRole("heading", { name: "Welcome back, Dana Lin" })
    ).toBeVisible();

    // Start New Case from Dashboard
    await page.getByRole("button", { name: /Start New Case/i }).first().click();
    await expect(
      page.getByText(/Start a New Case — Drop Your Files & Folders/i)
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
        .getByPlaceholder(/Redwood Retail Group Inc\./i)
        .fill("Redwood Retail Group Inc.");

      await page
        .getByRole("button", { name: /Scan Files & Build Attorney Brief/i })
        .click();

      await expect(
        page.getByRole("button", { name: /Back to Dashboard/i })
      ).toBeVisible({ timeout: 10_000 });
      await expect(page.getByText(/AI analysis in progress/i)).toHaveCount(0, {
        timeout: 30_000,
      });
      await expect(page.getByText("2 / 2 readable")).toBeVisible();
      await expect(page.getByText(/Client View · Counsel Reviews Approvals/i)).toBeVisible();

      // The AI strategy plan is attorney-only: no tab, and not in any API response.
      await expect(page.getByRole("button", { name: /Action Plan/i })).toHaveCount(0);
      // Party & role panels are read-only in Client View
      await expect(page.getByRole("button", { name: /Ask AI/i })).toHaveCount(0);
      // Client DOES get the Next Legal Steps tab, Dates & Deadlines, Calendar, Self-Help & Drafts, and Case Bot
      await expect(page.getByRole("button", { name: /Next Legal Steps/i })).toBeVisible();
      await page.getByRole("button", { name: /Dates & Deadlines/i }).click();
      await expect(page.getByRole("button", { name: /Add Personal Deadline/i })).toBeVisible();
      await expect(page.getByRole("button", { name: /Suggest to Attorney/i })).toBeVisible();
      await expect(page.getByRole("button", { name: /^Calendar$/i })).toBeVisible();
      await page.getByRole("button", { name: /Self-Help & Drafts/i }).click();
      await expect(page.getByText(/Self-Help Document Studio/i)).toBeVisible();
      await expect(page.getByRole("button", { name: /Objective Memorandum/i })).toHaveCount(0);
      await expect(page.getByRole("button", { name: /Persuasive \/ Demand Letter/i })).toBeVisible();
      const listRes = await page.request.get("/api/matters");
      const { matters } = await listRes.json();
      expect(matters).toHaveLength(1);
      expect(matters[0].matter.legalPlan).toBeUndefined();
      const matterId: string = matters[0].matter.id;
      const wsRes = await page.request.get(`/api/matters/${matterId}`);
      expect((await wsRes.json()).workspace.matter.legalPlan).toBeUndefined();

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
        page.getByRole("button", { name: /Back to Dashboard/i })
      ).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText(/Brooks Studio LLC/i).first()).toBeVisible();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
