import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMatter, resetDbConnectionForTests } from "@/lib/domain/db";
import { ingestUploadedFile } from "@/lib/pipeline/ingest";
import { processMatterUploads } from "@/lib/pipeline/run-pipeline";

describe("Software Intake: Original Preservation, Working Copies & Deduplication", () => {
  let tmpDir: string;
  const matterId = "matter-ingest-test";

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ja-ingest-"));
    process.env.DATA_DIR = tmpDir;
    process.env.JA_DB_PATH = path.join(tmpDir, "test.db");
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.AI_PROVIDER;
    await resetDbConnectionForTests();

    await createMatter({
      id: matterId,
      title: "Test Matter",
      clientName: "Client A",
      clientEmail: "a@example.com",
      opposingParty: "Party B",
      opposingAliases: [],
      jurisdiction: "California",
      disputeType: "Contract",
      clientSummary: "Summary",
      stage: "triage",
      urgency: "normal",
      conflictStatus: "clear",
      engagementAcknowledged: true,
      extractionProvider: "unconfigured",
      isSample: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  });

  afterEach(async () => {
    await resetDbConnectionForTests();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("archives immutable originals separate from working copies, deduplicates SHA-256, and queues pending AI scan", async () => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const p1 = pdf.addPage();
    p1.drawText("Section 12.1 Governing Law: State of California.", {
      x: 50,
      y: 700,
      size: 12,
      font,
    });
    const pdfBytes = Buffer.from(await pdf.save());

    const r1 = await ingestUploadedFile(matterId, {
      filename: "contract.pdf",
      relativePath: "Folder/Contracts/contract.pdf",
      mimeType: "application/pdf",
      buffer: pdfBytes,
    });

    // Software only prepares originals + working copies without running regex extraction
    expect(r1.document.ingestionStatus).toBe("pending_ai_scan");
    expect(r1.document.relativePath).toBe("Folder/Contracts/contract.pdf");
    expect(r1.document.originalPath).toContain(`${path.sep}originals${path.sep}`);
    expect(r1.document.storagePath).toContain(`${path.sep}working${path.sep}`);
    expect(fs.readFileSync(r1.document.originalPath!)).toEqual(pdfBytes);
    expect(fs.readFileSync(r1.document.storagePath)).toEqual(pdfBytes);
    expect(r1.pages).toEqual([]);

    // Exact duplicate caught by SHA-256
    const rDup = await ingestUploadedFile(matterId, {
      filename: "contract_copy.pdf",
      mimeType: "application/pdf",
      buffer: pdfBytes,
    });
    expect(rDup.document.ingestionStatus).toBe("duplicate");
    expect(rDup.document.duplicateOfDocId).toBe(r1.document.id);

    // Empty 0-byte upload flagged immediately
    const rEmpty = await ingestUploadedFile(matterId, {
      filename: "empty.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.alloc(0),
    });
    expect(rEmpty.document.ingestionStatus).toBe("corrupt_unreadable");
  });

  it("does not fabricate deterministic regex facts when no AI key is configured in .env", async () => {
    const contractBuf = Buffer.from(
      "MASTER SERVICES AGREEMENT. Governed by the laws of the State of California. Liability cap $40,000.",
      "utf8"
    );
    const ws = await processMatterUploads(matterId, [
      {
        filename: "contract.txt",
        mimeType: "text/plain",
        buffer: contractBuf,
      },
    ]);

    expect(ws).toBeTruthy();
    expect(ws!.matter.extractionProvider).toBe("unconfigured");
    expect(ws!.facts).toEqual([]);
    expect(ws!.documents[0].ingestionStatus).toBe("pending_ai_scan");
    expect(ws!.metrics.coverage.pendingAiScan).toBe(1);
    expect(ws!.metrics.coverage.ocrNeeded).toBe(0);
    expect(ws!.metrics.coverage.unreadableOrUnsupported).toBe(0);
    expect(ws!.contradictions[0].title).toBe("AI Analysis Pending");
    expect(ws!.contradictions[0].description).not.toMatch(/\.env|API_KEY|provider/i);
  });
});
