import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import mammoth from "mammoth";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  deleteDraft,
  getDb,
  getDraft,
  getMatterWorkspaceForUser,
  listDraftsByMatter,
  resetDbConnectionForTests,
  upsertDraft,
} from "@/lib/domain/db";
import type {
  MatterWorkspace,
  UserAccount,
} from "@/lib/domain/types";
import { LEGAL_DRAFT_TASK_TYPES } from "@/lib/domain/validation";
import {
  buildDraftDocx,
  buildDraftPdf,
  buildDraftText,
  draftFilename,
} from "@/lib/drafting/export";
import { generateLegalDraft } from "@/lib/drafting/generator";
import { LEGAL_TASK_CATALOG, LEGAL_TASK_LIST } from "@/lib/drafting/task-catalog";

async function readPdfText(bytes: Uint8Array): Promise<string> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: bytes.slice(), useSystemFonts: false });
  const pdf = await task.promise;
  const pages: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const content = await (await pdf.getPage(i)).getTextContent();
    pages.push(content.items.map((it) => ("str" in it ? it.str : "")).join(" "));
  }
  await task.destroy();
  return pages.join("\n");
}

function makeWorkspace(): MatterWorkspace {
  return {
    matter: {
      id: "m-draft-test",
      title: "Apex Logistics v. Meridian Supply",
      clientName: "Apex Logistics LLC",
      clientEmail: "legal@apex.example",
      opposingParty: "Meridian Supply Corp.",
      opposingAliases: ["Meridian"],
      jurisdiction: "California",
      disputeType: "Breach of Master Services Agreement",
      claimedAmountCents: 12500000,
      hardDeadlineDate: "2026-04-15",
      hardDeadlineReason: "Contractual cure period expires",
      clientSummary:
        "Meridian failed to pay three milestone invoices despite written notice.",
      stage: "attorney_review",
      urgency: "high",
      conflictStatus: "clear",
      engagementAcknowledged: true,
      extractionProvider: "deterministic",
      governingLaw: "California law",
      venueOrArbitration: "Superior Court of California, County of Los Angeles",
      curePeriodDays: 15,
      liabilityCapCents: 10000000,
      clientRole: {
        role: "plaintiff",
        source: "user",
        confidence: "high",
        rationale: "Client is pursuing unpaid invoices.",
        evidence: [],
        decidedAt: "2026-03-01T00:00:00.000Z",
      },
      legalPlan: {
        executiveThesis: "CONFIDENTIAL-STRATEGY-DO-NOT-LEAK-TO-CLIENT",
        winningLeverage: ["Signed MSA"],
        keyVulnerabilities: ["Cap of $100k"],
        steps: [],
      },
      isSample: false,
      createdAt: "2026-03-01T00:00:00.000Z",
      updatedAt: "2026-03-01T00:00:00.000Z",
    },
    documents: [
      {
        id: "doc-msa",
        matterId: "m-draft-test",
        filename: "01_MSA.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1024,
        sha256: "a".repeat(64),
        docKind: "contract",
        ingestionStatus: "parsed_ok",
        pageCount: 2,
        storagePath: "/tmp/01_MSA.pdf",
        uploadedAt: "2026-03-01T00:00:00.000Z",
      },
    ],
    pagesByDocument: {
      "doc-msa": [
        {
          id: "p1",
          documentId: "doc-msa",
          pageNumber: 1,
          textContent:
            "Master Services Agreement between Apex Logistics LLC and Meridian Supply Corp. Payment due Net 30.",
        },
      ],
    },
    facts: [
      {
        id: "f1",
        matterId: "m-draft-test",
        category: "contract_term",
        elementKey: "formation",
        title: "Executed MSA",
        summary: "Parties executed the Master Services Agreement on Jan 10, 2026.",
        eventDate: "2026-01-10",
        sourceType: "primary_document",
        verificationStatus: "verified_quote",
        anchor: {
          documentId: "doc-msa",
          documentName: "01_MSA.pdf",
          pageNumber: 1,
          verbatimQuote: "Master Services Agreement between Apex Logistics LLC",
          charStart: 0,
          charEnd: 51,
          matchConfidence: "exact",
        },
        createdAt: "2026-03-01T00:00:00.000Z",
      },
      {
        id: "f2",
        matterId: "m-draft-test",
        category: "payment",
        elementKey: "breach",
        title: "Unpaid milestone invoices",
        summary: "Meridian failed to remit $125,000.00 across three invoices.",
        eventDate: "2026-02-20",
        amountCents: 12500000,
        sourceType: "primary_document",
        verificationStatus: "attorney_approved",
        createdAt: "2026-03-01T00:00:00.000Z",
      },
    ],
    elements: [
      {
        id: "el1",
        matterId: "m-draft-test",
        elementKey: "formation",
        label: "1. Contract Formation",
        status: "supported",
        summary: "Signed MSA establishes binding obligations.",
        supportingFactIds: ["f1"],
        missingDetails: [],
      },
      {
        id: "el2",
        matterId: "m-draft-test",
        elementKey: "breach",
        label: "2. Material Breach & Damages",
        status: "partial_or_disputed",
        summary: "Invoices total $125,000 but $100,000 liability cap may apply.",
        supportingFactIds: ["f2"],
        missingDetails: ["Signed delivery acceptance for Milestone 3"],
      },
    ],
    contradictions: [
      {
        id: "c1",
        matterId: "m-draft-test",
        severity: "warning",
        title: "Liability cap below claimed amount",
        description: "Contract cap is $100,000.00 vs. $125,000.00 claimed.",
        relatedFactIds: ["f2"],
        resolved: false,
      },
    ],
    questions: [
      {
        id: "q1",
        matterId: "m-draft-test",
        question: "Did Meridian send any written defect objection during the 15-day cure window?",
        reason: "Establishes whether payment withholding was excused.",
        status: "pending",
      },
    ],
    auditEvents: [],
    timings: [],
    metrics: {
      coverage: {
        totalFiles: 1,
        parsedOk: 1,
        ocrCompleted: 0,
        pendingAiScan: 0,
        ocrNeeded: 0,
        duplicates: 0,
        unreadableOrUnsupported: 0,
      },
      totalFacts: 2,
      verifiedQuoteFacts: 1,
      attorneyApprovedFacts: 1,
      attorneyRejectedFacts: 0,
      unverifiedInferenceFacts: 0,
      clientClaimFacts: 0,
      provenancePassRate: 100,
      unresolvedContradictions: 1,
      pendingClarifications: 1,
      totalClarifications: 1,
    },
  };
}

describe("Submittable Legal Drafting Suite (all 11 tasks)", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ja-drafts-test-"));
  const prevDbPath = process.env.JA_DB_PATH;
  const prevAiProvider = process.env.AI_PROVIDER;

  beforeAll(async () => {
    process.env.JA_DB_PATH = path.join(tmpDir, "test.db");
    process.env.AI_PROVIDER = "deterministic";
    await resetDbConnectionForTests();
  });

  afterAll(async () => {
    await resetDbConnectionForTests();
    if (prevDbPath === undefined) delete process.env.JA_DB_PATH;
    else process.env.JA_DB_PATH = prevDbPath;
    if (prevAiProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = prevAiProvider;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("lists every legal work-product type, with the attorney memo on its own page", () => {
    expect(LEGAL_TASK_LIST).toHaveLength(12);
    expect(LEGAL_TASK_LIST.some((t) => t.taskType === "attorney_case_memo")).toBe(false);
    expect(new Set(LEGAL_TASK_LIST.map((t) => t.taskType))).toEqual(
      new Set(LEGAL_DRAFT_TASK_TYPES.filter((t) => t !== "attorney_case_memo"))
    );
  });

  it.each(LEGAL_DRAFT_TASK_TYPES)(
    "generates and exports %s in submittable PDF, DOCX, and TXT formats",
    async (taskType) => {
      const ws = makeWorkspace();
      const spec = LEGAL_TASK_CATALOG[taskType];

      const draft = await generateLegalDraft({
        workspace: ws,
        taskType,
        userRole: "attorney",
        authorName: "Jordan Vance, Esq.",
        metadata: {
          firmOrOrg: "Vance & Associates LLP",
          caseNumber: "26STCV04192",
        },
      });

      expect(draft.taskType).toBe(taskType);
      expect(draft.sections.length).toBeGreaterThanOrEqual(3);
      for (const reqHeading of spec.requiredSections) {
        expect(
          draft.sections.some((s) => s.heading.includes(reqHeading.split(" ")[0]))
        ).toBe(true);
      }

      // 1. Plain Text submission export
      const txt = buildDraftText(draft);
      expect(txt).toContain(draft.sections[0].heading);
      expect(txt).toContain("Apex Logistics LLC");

      // 2. Submittable PDF export (parsed back via pdfjs)
      const pdfBytes = await buildDraftPdf(draft);
      expect(pdfBytes.byteLength).toBeGreaterThan(1000);
      const pdfContent = await readPdfText(pdfBytes);
      expect(pdfContent).toContain("Page 1 of");
      expect(pdfContent).toContain("Apex Logistics LLC");

      // Check task-specific formal submission elements
      if (draft.formatStyle === "court_filing") {
        expect(pdfContent).toContain("26STCV04192");
      }
      if (draft.formatStyle === "memo_header") {
        expect(pdfContent).toContain("MEMORANDUM");
        expect(pdfContent).toContain("TO:");
      }
      if (spec.includesCertificateOfService) {
        expect(txt).toContain("CERTIFICATE OF SERVICE");
        expect(pdfContent).toContain("CERTIFICATE OF SERVICE");
      }
      if (spec.includesVerification) {
        expect(txt).toContain("VERIFICATION");
        expect(pdfContent).toContain("VERIFICATION");
      }
      if (spec.includesWitnessAttestation) {
        expect(txt).toContain("ATTESTATION OF WITNESSES");
        expect(txt).toContain("Witness 1:");
        expect(txt).toContain("Witness 2:");
        expect(pdfContent).toContain("ATTESTATION OF WITNESSES");
      }
      if (spec.includesDualSignatures) {
        expect(txt).toContain("IN WITNESS WHEREOF");
        expect(pdfContent).toContain("IN WITNESS WHEREOF");
      }
      if (spec.includesJudicialSignature) {
        expect(txt).toContain("IT IS SO ORDERED.");
        expect(pdfContent).toContain("IT IS SO ORDERED.");
      }

      // 3. Editable Word (.docx) export (parsed back via mammoth)
      const docxBytes = buildDraftDocx(draft);
      expect(docxBytes.byteLength).toBeGreaterThan(1000);
      const extracted = await mammoth.extractRawText({
        buffer: Buffer.from(docxBytes),
      });
      expect(extracted.value).toContain("Apex Logistics LLC");
      expect(extracted.value).toContain(draft.sections[0].heading);

      expect(draftFilename(draft, "pdf", ws.matter.title)).toMatch(/\.pdf$/);
      expect(draftFilename(draft, "docx", ws.matter.title)).toMatch(/\.docx$/);
      expect(draftFilename(draft, "txt", ws.matter.title)).toMatch(/\.txt$/);
    }
  );

  it("persists drafts in SQLite and enforces attorney_only visibility redaction for clients", async () => {
    const ws = makeWorkspace();
    const dbModule = await import("@/lib/domain/db");
    await dbModule.createMatter(ws.matter);

    const sharedDraft = await generateLegalDraft({
      workspace: ws,
      taskType: "persuasive_demand_letter",
      userRole: "attorney",
      visibility: "shared",
    });
    const internalMemo = await generateLegalDraft({
      workspace: ws,
      taskType: "objective_memorandum",
      userRole: "attorney",
      visibility: "attorney_only",
    });

    await upsertDraft(sharedDraft);
    await upsertDraft(internalMemo);

    const all = await listDraftsByMatter(ws.matter.id);
    expect(all).toHaveLength(2);
    expect((await getDraft(ws.matter.id, internalMemo.id))?.id).toBe(
      internalMemo.id
    );

    const clientUser: UserAccount = {
      id: "u-client",
      email: "client@example.com",
      fullName: "Client User",
      role: "client",
      isActive: true,
      createdAt: "2026-03-01T00:00:00.000Z",
    };
    const attorneyUser: UserAccount = {
      ...clientUser,
      id: "u-atty",
      role: "attorney",
    };

    await (await getDb()).batch(
      [clientUser, attorneyUser].flatMap((u) => [
        { sql: "INSERT INTO users (id, email, full_name, role, password_hash, created_at) VALUES (?, ?, ?, ?, '', ?)", args: [u.id, `${u.id}@example.com`, u.fullName, u.role, u.createdAt] },
        { sql: "INSERT INTO matter_access VALUES (?, ?, 'viewer', ?)", args: [ws.matter.id, u.id, u.createdAt] },
      ])
    );
    const clientWs = await getMatterWorkspaceForUser(ws.matter.id, clientUser);
    const attorneyWs = await getMatterWorkspaceForUser(ws.matter.id, attorneyUser);

    // Sharing alone isn't enough: an attorney has to approve a document first.
    expect(clientWs?.drafts).toEqual([]);
    expect(attorneyWs?.drafts).toHaveLength(2);

    await upsertDraft({ ...sharedDraft, status: "ready_for_submission" });
    const afterApproval = await getMatterWorkspaceForUser(ws.matter.id, clientUser);
    expect(afterApproval?.drafts?.map((d) => d.id)).toEqual([sharedDraft.id]);

    expect(await deleteDraft(ws.matter.id, sharedDraft.id)).toBe(true);
    expect(await listDraftsByMatter(ws.matter.id)).toHaveLength(1);
  });
});
