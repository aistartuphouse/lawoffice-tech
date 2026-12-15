import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createMatter,
  getMatter,
  listPagesByDocument,
  resetDbConnectionForTests,
  setClientRoleAssessment,
} from "@/lib/domain/db";
import {
  ingestMatterUploads,
  processMatterUploads,
  reanalyzeMatter,
  runMatterAnalysisSlice,
} from "@/lib/pipeline/run-pipeline";

describe("Pure AI Document Scan & Analysis Pipeline (via OpenAI Responses HTTP client)", () => {
  let tmpDir: string;
  let server: http.Server;
  let baseUrl: string;
  let capturedPdfInputs = 0;
  let sawGuessedPageText = false;
  let rolePrompts = 0;
  let scanHits = 0;
  let analysisHits = 0;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ja-ai-pipe-"));
    process.env.DATA_DIR = tmpDir;
    process.env.JA_DB_PATH = path.join(tmpDir, "test.db");
    capturedPdfInputs = 0;
    sawGuessedPageText = false;
    rolePrompts = 0;
    scanHits = 0;
    analysisHits = 0;

    // Spin up local OpenAI Responses API server to test real SDK HTTP integration
    server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const bodyRaw = Buffer.concat(chunks).toString("utf8");
        const body = JSON.parse(bodyRaw || "{}");
        const allInputs = Array.isArray(body?.input) ? body.input : [];
        const userMsg = allInputs.find((m: { role?: string }) => m.role === "user") || allInputs[0];
        const userContent = userMsg?.content;
        const promptText = Array.isArray(userContent)
          ? userContent.map((c: { text?: string }) => c.text || "").join("\n")
          : String(userContent || "");

        const hasPdfFile =
          Array.isArray(userContent) &&
          userContent.some(
            (c: { type?: string; file_data?: string }) =>
              c.type === "input_file" &&
              String(c.file_data || "").startsWith("data:application/pdf;base64,")
          );
        if (hasPdfFile) capturedPdfInputs++;

        let jsonOutput: unknown;
        if (promptText.includes("Decide which side of this dispute the CLIENT is on")) {
          // Final analysis step: which side the client is on.
          rolePrompts++;
          const csvDocId = promptText.match(/\[DOC id="([^"]+)" name="Ledger\.csv"/)?.[1] || "";
          jsonOutput = {
            role: "plaintiff",
            confidence: "high",
            rationale: "The ledger shows Beta LLC owes the client an unpaid invoice.",
            evidence: [{ documentId: csvDocId, pageNumber: 1, verbatimQuote: "2026-02-01,INV-101,$20000.00" }],
          };
        } else if (promptText.includes("Scan every page of this PDF working copy")) {
          scanHits++;
          // Stage 1A: Page 1 crisp, Page 2 read with one blurry line flagged, Page 3
          // illegible (the model still returns a guess, which must never be used)
          jsonOutput = {
            docKind: "contract",
            pages: [
              {
                pageNumber: 1,
                status: "parsed_ok",
                textContent:
                  "MASTER SERVICES AGREEMENT. Effective Date: 2026-01-15. Signed by /s/ Alice Smith. Section 8.1: 15 days written notice to cure. Section 10.1: State of California.",
              },
              {
                pageNumber: 2,
                status: "partial_artifacts",
                textContent:
                  "Section 14.2: Aggregate liability cap shall not exceed $50,000. Signed [illegible day] Jan 2026.",
                uncertainLines: [
                  {
                    snippet: "Signed [illegible day] Jan 2026.",
                    reason: "Blurry ink stamp obscures exact signature day",
                    confidence: "low",
                  },
                ],
              },
              {
                pageNumber: 3,
                status: "unreadable",
                textContent: "GUESSED PAGE THREE: Payment schedule of $99,999 due on signing.",
              },
            ],
            unreadablePages: [3],
          };
        } else if (promptText.includes("Scan and parse this working copy file")) {
          scanHits++;
          // Stage 1B: AI scans the CSV working copy
          jsonOutput = {
            docKind: "invoice_ledger",
            pages: [
              {
                pageNumber: 1,
                status: "parsed_ok",
                textContent:
                  "Date,Reference,Amount\n2026-02-01,INV-101,$20000.00\n2026-02-15,PAY-01,-$5000.00",
              },
            ],
            unreadablePages: [],
          };
        } else {
          analysisHits++;
          // Stage 2: AI receives Page 2 text despite artifacts + blurry-line warning + Page 3 gap, and produces legalPlan
          const docMatch = promptText.match(/\[DOC id="([^"]+)" name="[^"]*\.pdf"/);
          const pdfDocId = docMatch?.[1] || "";
          const hasPage2Text = promptText.includes("Aggregate liability cap shall not exceed $50,000");
          const hasBlurryWarning = promptText.includes("Blurry ink stamp obscures exact signature day");
          if (promptText.includes("GUESSED PAGE THREE")) sawGuessedPageText = true;
          jsonOutput = {
            governingLaw: "California",
            venueOrArbitration: null,
            curePeriodDays: 15,
            liabilityCapCents: hasPage2Text ? 5000000 : null,
            facts: [
              {
                category: "contract_term",
                elementKey: "formation",
                title: "California Governing Law Clause",
                summary: "Agreement is governed by California law.",
                eventDate: "2026-01-15",
                amountCents: null,
                documentId: pdfDocId,
                pageNumber: 1,
                verbatimQuote: "Section 10.1: State of California.",
              },
              ...(hasPage2Text
                ? [
                    {
                      category: "contract_term",
                      elementKey: "damages_and_caps",
                      title: "Liability Cap (Recovered from Artifact Page 2)",
                      summary: "Cap is $50,000.",
                      eventDate: null,
                      amountCents: 5000000,
                      documentId: pdfDocId,
                      pageNumber: 2,
                      verbatimQuote:
                        "Section 14.2: Aggregate liability cap shall not exceed $50,000.",
                    },
                    {
                      category: "signature",
                      elementKey: "formation",
                      title: "Execution Date (Blurry Stamp)",
                      summary: "Signed in January 2026.",
                      eventDate: null,
                      amountCents: null,
                      documentId: pdfDocId,
                      pageNumber: 2,
                      verbatimQuote: "Signed [illegible day] Jan 2026.",
                    },
                  ]
                : []),
              {
                category: "payment",
                elementKey: "damages_and_caps",
                title: "Payment Schedule (from guessed page)",
                summary: "Guessed text.",
                eventDate: null,
                amountCents: 9999900,
                documentId: pdfDocId,
                pageNumber: 3,
                verbatimQuote: "Payment schedule of $99,999 due on signing.",
              },
            ],
            elements: [
              {
                elementKey: "formation",
                label: "1. Contract Formation & Governing Terms",
                status: "supported",
                summary: "Executed contract under California law verified.",
                supportingFactIndices: [0],
                missingDetails: [],
              },
            ],
            contradictions: [
              {
                severity: "warning",
                title: "Blank Page (p. 3) & Blurry Signature Date (p. 2)",
                description: hasBlurryWarning
                  ? "Contract.pdf p. 3 is blank, and p. 2 has a blurry signature date line."
                  : "Contract.pdf p. 3 is blank.",
                relatedFactIndices: [0],
              },
            ],
            questions: [
              {
                question: "Please verify the blurry signature day on Contract.pdf p. 2 and supply p. 3.",
                reason: "Ensures exact execution date and full page coverage.",
                relatedFactIndex: 0,
              },
            ],
            legalPlan: {
              executiveThesis:
                "Enforce unpaid balance under California governing law while respecting the $50,000 liability cap and curing the 15-day written notice condition.",
              winningLeverage: [
                "Executed contract signed by /s/ Alice Smith (p. 1).",
                "$15,000 net unpaid ledger balance sits safely within the $50,000 cap (p. 2).",
              ],
              keyVulnerabilities: [
                "Verify blurry signature day on Contract.pdf p. 2 against original before demand.",
              ],
              steps: [
                {
                  priority: "immediate",
                  title: "Issue Formal 15-Day Written Cure Notice",
                  rationale: "Section 8.1 requires 15 days written notice before termination/suit.",
                  actionItems: [
                    "Serve written notice of non-payment with $15,000 invoice breakdown.",
                    "Preserve signed proof of delivery.",
                  ],
                },
                {
                  priority: "pre_litigation",
                  title: "Verify Original Ink Stamp on Page 2 & Prepare Demand",
                  rationale: "Confirm exact execution date before filing complaint.",
                  actionItems: ["Inspect high-res original Contract.pdf p. 2."],
                },
              ],
            },
          };
        }

        const payload = {
          id: "resp_test",
          object: "response",
          output_text: JSON.stringify(jsonOutput),
          output: [
            {
              type: "message",
              role: "assistant",
              content: [
                {
                  type: "output_text",
                  text: JSON.stringify(jsonOutput),
                },
              ],
            },
          ],
        };
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
      });
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}/v1`;

    process.env.AI_PROVIDER = "openai";
    process.env.OPENAI_API_KEY = "test-openai-key";
    process.env.OPENAI_BASE_URL = baseUrl;
    await resetDbConnectionForTests();
  });

  afterEach(async () => {
    delete process.env.OPENAI_BASE_URL;
    delete process.env.OPENAI_API_KEY;
    delete process.env.AI_PROVIDER;
    await resetDbConnectionForTests();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("sends PDF and CSV working copies to the AI model, stores AI-parsed pages & unreadablePages, and runs AI legal analysis", async () => {
    const matterId = "matter-ai-test";
    await createMatter({
      id: matterId,
      title: "AI Pipeline Matter",
      clientName: "Alice Smith",
      clientEmail: "alice@example.com",
      opposingParty: "Beta LLC",
      opposingAliases: [],
      jurisdiction: "California",
      disputeType: "Contract Dispute",
      clientSummary: "Unpaid invoices.",
      stage: "triage",
      urgency: "normal",
      conflictStatus: "clear",
      engagementAcknowledged: true,
      extractionProvider: "openai",
      isSample: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const p1 = pdf.addPage();
    p1.drawText("Contract Page 1", { x: 50, y: 700, size: 12, font });
    const p2 = pdf.addPage();
    p2.drawText("Artifact scan page 2", { x: 50, y: 700, size: 12, font });
    pdf.addPage(); // Page 3 intentionally blank
    const pdfBuf = Buffer.from(await pdf.save());
    const csvBuf = Buffer.from("Date,Reference,Amount\n2026-02-01,INV-101,$20000.00", "utf8");

    const ws = await processMatterUploads(matterId, [
      { filename: "Contract.pdf", mimeType: "application/pdf", buffer: pdfBuf },
      { filename: "Ledger.csv", mimeType: "text/csv", buffer: csvBuf },
    ]);

    expect(ws).toBeTruthy();
    expect(capturedPdfInputs).toBe(1);
    expect(ws!.matter.extractionProvider).toBe("openai");
    expect(ws!.matter.governingLaw).toBe("California");
    expect(ws!.matter.curePeriodDays).toBe(15);
    expect(ws!.matter.liabilityCapCents).toBe(5000000);

    const pdfDoc = ws!.documents.find((d) => d.filename === "Contract.pdf")!;
    expect(pdfDoc.ingestionStatus).toBe("parsed_ok");
    // Only truly blank Page 3 is marked unreadable; Page 2 with artifacts is recovered & used!
    expect(pdfDoc.unreadablePages).toEqual([3]);
    expect(pdfDoc.statusNote).toContain("p. 2");
    expect(pdfDoc.statusNote).toContain("p. 3");
    expect(pdfDoc.originalPath).toContain(`${path.sep}originals${path.sep}`);
    expect(pdfDoc.storagePath).toContain(`${path.sep}working${path.sep}`);

    // AI-parsed pages persisted for SourceViewer right-hand Text Layer including blurry-line warnings
    const pdfPages = ws!.pagesByDocument[pdfDoc.id];
    expect(pdfPages).toHaveLength(3);
    expect(pdfPages[0].readabilityStatus).toBe("parsed_ok");
    expect(pdfPages[1].readabilityStatus).toBe("partial_artifacts");
    expect(pdfPages[1].uncertainSegments).toHaveLength(1);
    expect(pdfPages[1].uncertainSegments![0].snippet).toContain("[illegible day]");
    expect(pdfPages[2].readabilityStatus).toBe("unreadable");

    // Facts recovered from BOTH Page 1 and artifact Page 2 are verified!
    const verifiedFact = ws!.facts.find((f) => f.title === "California Governing Law Clause");
    expect(verifiedFact?.verificationStatus).toBe("verified_quote");
    const capFact = ws!.facts.find((f) => f.title.includes("Liability Cap"));
    expect(capFact?.verificationStatus).toBe("verified_quote");
    expect(capFact?.anchor?.pageNumber).toBe(2);

    // A quote on the line the scan flagged as blurry is not treated as proof.
    const blurryFact = ws!.facts.find((f) => f.title === "Execution Date (Blurry Stamp)");
    expect(blurryFact?.verificationStatus).toBe("uncertain_scan_quote");
    expect(blurryFact?.anchor?.pageNumber).toBe(2);

    // Text the model returned for a page it called unreadable is a guess: it is
    // never sent to the analysis and can never verify a quote.
    expect(sawGuessedPageText).toBe(false);
    const guessedFact = ws!.facts.find((f) => f.title.includes("guessed page"));
    expect(guessedFact?.verificationStatus).toBe("unverified_inference");

    // AI legal next-steps strategy plan generated and stored
    expect(ws!.matter.legalPlan).toBeTruthy();
    expect(ws!.matter.legalPlan!.executiveThesis).toContain("California governing law");
    expect(ws!.matter.legalPlan!.steps).toHaveLength(2);
    expect(ws!.matter.legalPlan!.steps[0].priority).toBe("immediate");

    // The AI is asked which side the client is on as the last analysis step,
    // and its quote is verified against the scanned ledger.
    expect(rolePrompts).toBe(1);
    expect(ws!.matter.clientRole).toMatchObject({
      role: "plaintiff",
      source: "ai",
      confidence: "high",
      provider: "openai",
    });
    expect(ws!.matter.clientRole!.evidence).toHaveLength(1);
    expect(ws!.matter.clientRole!.evidence[0].documentName).toBe("Ledger.csv");
    expect(ws!.auditEvents.some((e) => e.action === "CLIENT_ROLE_DETECTED")).toBe(true);

    // Re-running replaces an AI answer...
    await reanalyzeMatter(matterId);
    expect(rolePrompts).toBe(2);

    // ...but never a side a person set by hand.
    await setClientRoleAssessment(matterId, {
      role: "defendant",
      source: "user",
      confidence: "high",
      rationale: "Set by the attorney.",
      evidence: [],
      decidedAt: new Date().toISOString(),
    });
    await reanalyzeMatter(matterId);
    expect(rolePrompts).toBe(2);
    expect((await getMatter(matterId))!.clientRole).toMatchObject({ role: "defendant", source: "user" });
  });

  it("without an AI key, still fills in the client's side from the intake account", async () => {
    process.env.AI_PROVIDER = "deterministic";
    const matterId = "matter-no-ai";
    await createMatter({
      id: matterId,
      title: "No AI Matter",
      clientName: "Northgate",
      clientEmail: "n@example.com",
      opposingParty: "Pacific Harbor",
      opposingAliases: [],
      jurisdiction: "Washington",
      disputeType: "Construction",
      clientSummary: "Pacific Harbor served a Notice of Default claiming $85,000 in back-charges. We never signed the revised schedule.",
      stage: "triage",
      urgency: "normal",
      conflictStatus: "clear",
      engagementAcknowledged: true,
      extractionProvider: "deterministic",
      isSample: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const ws = await processMatterUploads(matterId, [
      { filename: "Notice.txt", mimeType: "text/plain", buffer: Buffer.from("Notice of Default", "utf8") },
    ]);
    expect(rolePrompts).toBe(0);
    expect(ws!.matter.clientRole).toMatchObject({ role: "defendant", source: "rules" });
  });

  it("retries transient 503 server errors and exposes only vague messages when retries exhaust", async () => {
    process.env.AI_MAX_RETRIES = "1";
    process.env.AI_RETRY_BASE_DELAY_MS = "10";
    process.env.AI_RETRY_MAX_DELAY_MS = "10";

    // Override server handler to always return HTTP 503 so retries exhaust cleanly
    server.removeAllListeners("request");
    let requestHits = 0;
    server.on("request", (_req, res) => {
      requestHits++;
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "upstream 503 congestion secret trace" } }));
    });

    const matterId = "matter-fail-test";
    await createMatter({
      id: matterId,
      title: "Exhausted Retry Matter",
      clientName: "Alice Smith",
      clientEmail: "alice@example.com",
      opposingParty: "Beta LLC",
      opposingAliases: [],
      jurisdiction: "California",
      disputeType: "Contract Dispute",
      clientSummary: "Unpaid invoices.",
      stage: "triage",
      urgency: "normal",
      conflictStatus: "clear",
      engagementAcknowledged: true,
      extractionProvider: "openai",
      isSample: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const ws = await processMatterUploads(matterId, [
      { filename: "Contract.txt", mimeType: "text/plain", buffer: Buffer.from("Sample contract", "utf8") },
    ]);

    expect(ws).toBeTruthy();
    // 1 initial attempt + 1 retry = 2 total hits
    expect(requestHits).toBe(2);
    expect(ws!.documents[0].ingestionStatus).toBe("ai_scan_failed");
    expect(ws!.documents[0].statusNote).toBe("Unable to finish processing this document right now.");
    expect(ws!.contradictions[0].title).toBe("Task Could Not Be Completed");
    expect(ws!.contradictions[0].description).not.toMatch(/503|retry|congestion|trace/i);

    delete process.env.AI_MAX_RETRIES;
    delete process.env.AI_RETRY_BASE_DELAY_MS;
    delete process.env.AI_RETRY_MAX_DELAY_MS;
  });

  it("supports scanOnly for unscanned files and analyzeOnly across already-scanned files", async () => {
    const matterId = "matter-scan-analyze-split";
    await createMatter({
      id: matterId,
      title: "Split Scan and Analysis Matter",
      clientName: "Alice Smith",
      clientEmail: "alice@example.com",
      opposingParty: "Beta LLC",
      opposingAliases: [],
      jurisdiction: "California",
      disputeType: "Contract Dispute",
      clientSummary: "Beta LLC owes $20,000 on invoice INV-101.",
      stage: "triage",
      urgency: "normal",
      conflictStatus: "clear",
      engagementAcknowledged: true,
      extractionProvider: "openai",
      isSample: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    // Initial upload: scans Ledger.csv (1 scan hit) and analyzes the case.
    await processMatterUploads(matterId, [
      {
        filename: "Ledger.csv",
        mimeType: "text/csv",
        buffer: Buffer.from("Date,Reference,Amount\n2026-02-01,INV-101,$20000.00", "utf8"),
      },
    ]);
    expect(scanHits).toBe(1);
    expect(analysisHits).toBeGreaterThanOrEqual(1);

    // Stage a second file without scanning it yet (leaves it pending_ai_scan).
    await ingestMatterUploads(matterId, [
      {
        filename: "Addendum.csv",
        mimeType: "text/csv",
        buffer: Buffer.from("Date,Reference,Amount\n2026-02-15,PAY-01,-$5000.00", "utf8"),
      },
    ]);

    scanHits = 0;
    analysisHits = 0;
    rolePrompts = 0;

    // scanOnly scans only the newly staged unscanned file and skips Step 2 analysis.
    const afterScanOnly = await runMatterAnalysisSlice({
      matterId,
      forceRescanWorkingCopies: false,
      scanOnly: true,
    });
    expect(scanHits).toBe(1);
    expect(analysisHits).toBe(0);
    expect(rolePrompts).toBe(0);
    expect(
      afterScanOnly.workspace!.documents.every((d) => d.ingestionStatus === "parsed_ok")
    ).toBe(true);

    scanHits = 0;
    analysisHits = 0;
    rolePrompts = 0;

    // analyzeOnly skips all document scanning and runs Step 2 analysis across scanned docs.
    const afterAnalyzeOnly = await runMatterAnalysisSlice({
      matterId,
      forceRescanWorkingCopies: false,
      analyzeOnly: true,
    });
    expect(scanHits).toBe(0);
    expect(analysisHits).toBeGreaterThanOrEqual(1);
    expect(rolePrompts).toBe(1);
    expect(afterAnalyzeOnly.workspace!.documents).toHaveLength(2);
  });

  it("splits multi-page PDFs into 5-page chunks, checkpoints per chunk, and resumes mid-PDF across continuations", async () => {
    const requestedSpans: Array<[number, number]> = [];
    let inFlightScans = 0;
    let peakConcurrentScans = 0;

    server.removeAllListeners("request");
    server.on("request", (req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", async () => {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
        const allInputs = Array.isArray(body?.input) ? body.input : [];
        const userMsg = allInputs.find((m: { role?: string }) => m.role === "user") || allInputs[0];
        const userContent = userMsg?.content;
        const promptText = Array.isArray(userContent)
          ? userContent.map((c: { text?: string }) => c.text || "").join("\n")
          : String(userContent || "");

        let jsonOutput: unknown;
        const spanMatch = promptText.match(/original document pages (\d+) through (\d+)/);
        if (spanMatch) {
          inFlightScans++;
          peakConcurrentScans = Math.max(peakConcurrentScans, inFlightScans);
          const start = Number(spanMatch[1]);
          const end = Number(spanMatch[2]);
          requestedSpans.push([start, end]);
          await new Promise((r) => setTimeout(r, 25));
          inFlightScans--;
          jsonOutput = {
            docKind: "contract",
            pages: Array.from({ length: end - start + 1 }, (_, i) => ({
              pageNumber: start + i,
              status: "parsed_ok",
              textContent: `Contract clause text verified on page ${start + i}.`,
            })),
            unreadablePages: [],
          };
        } else if (promptText.includes("Decide which side of this dispute the CLIENT is on")) {
          jsonOutput = {
            role: "plaintiff",
            confidence: "high",
            rationale: "Claimant seeking unpaid balance.",
            evidence: [],
          };
        } else {
          jsonOutput = {
            governingLaw: "California",
            venueOrArbitration: null,
            curePeriodDays: null,
            liabilityCapCents: null,
            facts: [],
            elements: [],
            contradictions: [],
            questions: [],
            legalPlan: {
              executiveThesis: "Pursue claim.",
              winningLeverage: ["Signed contract."],
              keyVulnerabilities: [],
              steps: [
                {
                  priority: "immediate",
                  title: "Send demand",
                  rationale: "Preserve claim.",
                  actionItems: ["Deliver notice"],
                },
              ],
            },
            clientNextSteps: [
              {
                priority: "immediate",
                category: "documentation",
                title: "Gather executed copies",
                whyItMatters: "Confirms contract terms.",
                dueDate: null,
                checklist: ["Locate executed copy"],
              },
            ],
          };
        }

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            id: "resp_chunk_test",
            object: "response",
            output_text: JSON.stringify(jsonOutput),
            output: [
              {
                type: "message",
                role: "assistant",
                content: [{ type: "output_text", text: JSON.stringify(jsonOutput) }],
              },
            ],
          })
        );
      });
    });

    // Build a 12-page PDF -> three 5-page/2-page chunks: 1-5, 6-10, 11-12
    const pdfDoc = await PDFDocument.create();
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    for (let i = 1; i <= 12; i++) {
      const p = pdfDoc.addPage([600, 400]);
      p.drawText(`Page ${i}`, { x: 40, y: 340, size: 14, font });
    }
    const pdfBytes = Buffer.from(await pdfDoc.save());

    const matterId = "matter-pdf-chunk-resume";
    await createMatter({
      id: matterId,
      title: "Large PDF Resume Matter",
      clientName: "Alice Smith",
      clientEmail: "alice@example.com",
      opposingParty: "Beta LLC",
      opposingAliases: [],
      jurisdiction: "California",
      disputeType: "Contract Dispute",
      clientSummary: "Long contract PDF scan.",
      stage: "triage",
      urgency: "normal",
      conflictStatus: "clear",
      engagementAcknowledged: true,
      extractionProvider: "openai",
      isSample: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    await ingestMatterUploads(matterId, [
      { filename: "LargeContract.pdf", mimeType: "application/pdf", buffer: pdfBytes },
    ]);

    try {
      // Slice 1: concurrency=1 + already-expired softDeadlineMs scans 1 chunk (pp. 1-5),
      // saves those 5 pages to DB, and requests continuation before chunks 2-3.
      process.env.AI_MAX_CONCURRENT_REQUESTS = "1";
      const slice1 = await runMatterAnalysisSlice({
        matterId,
        softDeadlineMs: Date.now() - 1,
      });

      expect(slice1.needsContinuation).toBe(true);
      expect(requestedSpans).toEqual([[1, 5]]);
      const docId = slice1.workspace!.documents[0].id;
      expect(slice1.workspace!.documents[0].ingestionStatus).toBe("pending_ai_scan");
      expect(await listPagesByDocument(docId)).toHaveLength(5);

      // Slice 2: concurrency=3 runs the remaining 2 chunks (6-10 and 11-12) in parallel
      // without re-scanning pages 1-5.
      requestedSpans.length = 0;
      peakConcurrentScans = 0;
      process.env.AI_MAX_CONCURRENT_REQUESTS = "3";
      const slice2 = await runMatterAnalysisSlice({
        matterId,
        isContinuation: true,
      });

      expect(slice2.needsContinuation).toBeUndefined();
      expect(requestedSpans.sort((a, b) => a[0] - b[0])).toEqual([
        [6, 10],
        [11, 12],
      ]);
      expect(peakConcurrentScans).toBe(2);
      expect(slice2.workspace!.documents[0].ingestionStatus).toBe("parsed_ok");
      expect(slice2.workspace!.documents[0].pageCount).toBe(12);
      expect(await listPagesByDocument(docId)).toHaveLength(12);
    } finally {
      delete process.env.AI_MAX_CONCURRENT_REQUESTS;
    }
  });
});
