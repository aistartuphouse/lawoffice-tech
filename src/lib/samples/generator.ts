import crypto from "node:crypto";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import {
  addAuditEvent,
  addStageTiming,
  createMatter,
  deleteMatter,
  getDb,
  listMatters,
} from "@/lib/domain/db";
import { ensureDemoUsersSeeded } from "@/lib/auth/auth";
import type { Matter } from "@/lib/domain/types";
import type { RawUploadFile } from "@/lib/pipeline/ingest";
import { evaluateTriage } from "@/lib/pipeline/triage";
import { processMatterUploads } from "@/lib/pipeline/run-pipeline";

function wrapLine(text: string, maxChars = 88): string[] {
  if (text.length <= maxChars) return [text];
  const words = text.split(/\s+/);
  const out: string[] = [];
  let current = "";
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxChars) {
      current += ` ${w}`;
    } else {
      out.push(current);
      current = w;
    }
  }
  if (current) out.push(current);
  return out;
}

async function buildPdfBuffer(pages: string[]): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const page = doc.addPage([612, 792]);
    let y = 740;
    const rawLines = pages[pIdx].split("\n");
    for (let i = 0; i < rawLines.length; i++) {
      const rawLine = rawLines[i];
      const isHeading = i === 0 || /^[0-9]+(\.[0-9]+)?\.\s+[A-Z]/.test(rawLine);
      const wrapped = wrapLine(rawLine, isHeading ? 74 : 88);
      for (const line of wrapped) {
        page.drawText(line, {
          x: 50,
          y,
          size: isHeading ? 11.5 : 10,
          font: isHeading ? bold : font,
          color: rgb(0.1, 0.12, 0.16),
        });
        y -= isHeading ? 18 : 15;
        if (y < 60) break;
      }
      if (isHeading) y -= 3;
      if (y < 60) break;
    }
    page.drawText(`Page ${pIdx + 1} of ${pages.length}`, {
      x: 50,
      y: 34,
      size: 9,
      font,
      color: rgb(0.45, 0.48, 0.55),
    });
  }
  const bytes = await doc.save();
  return Buffer.from(bytes);
}

/**
 * Load (or with replaceExisting, rebuild) a sample case. Each client gets a
 * private copy (ownerUserId = their id) so one client's uploads, answers or
 * reset never touch another's. Attorneys/staff share the firm copy, which has
 * no owner.
 */
export async function createSampleMatterByKey(
  sampleKey: "apex" | "northgate",
  replaceExisting = false,
  ownerUserId?: string
): Promise<string> {
  const sampleTitle =
    sampleKey === "apex"
      ? "Apex Logistics Inc. v. Meridian Supply Co."
      : "Northgate Construction v. Pacific Harbor Builders LLC";

  const existing = (await listMatters()).find(
    (m) =>
      m.isSample &&
      m.title === sampleTitle &&
      (m.ownerUserId ?? undefined) === ownerUserId
  );
  if (existing && !replaceExisting) {
    return existing.id;
  }
  if (existing && replaceExisting) {
    await deleteMatter(existing.id);
  }

  const now = new Date();
  const nowIso = now.toISOString();

  if (sampleKey === "apex") {
    const triageInput = {
      clientName: "Apex Logistics Inc.",
      opposingParty: "Meridian Supply Co.",
      opposingAliases: ["Meridian Supply"],
      jurisdiction: "California",
      disputeType: "B2B Services MSA Breach & Unpaid Invoices",
      hardDeadlineDate: undefined,
      hardDeadlineReason: undefined,
      clientSummary:
        "Apex Logistics performed all Q1-Q2 freight routing integration milestones under the executed Master Services Agreement. Meridian Supply Co. owes $50,000.00 in unpaid fees and stopped responding after February 2026.",
    };
    const triage = evaluateTriage(triageInput, now);
    const matterId = crypto.randomUUID();
    const matter: Matter = {
      id: matterId,
      title: sampleTitle,
      clientName: triageInput.clientName,
      clientEmail: "legal-ops@apexlogistics.example",
      opposingParty: triageInput.opposingParty,
      opposingAliases: triageInput.opposingAliases,
      jurisdiction: triageInput.jurisdiction,
      disputeType: triageInput.disputeType,
      claimedAmountCents: 5000000, // $50,000.00 (overstates net ledger $25,500.00!)
      clientSummary: triageInput.clientSummary,
      stage: triage.initialStage,
      urgency: triage.urgency,
      conflictStatus: triage.conflictStatus,
      conflictNotes: triage.conflictNotes,
      engagementAcknowledged: true,
      extractionProvider: "deterministic",
      ownerUserId,
      isSample: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await createMatter(matter);
    await addStageTiming(matterId, "client_triage", 48000, "client", "Sample triage completed.");
    await addAuditEvent(
      matterId,
      "client",
      "INTAKE_SUBMITTED",
      "Client submitted contract-dispute triage and uploaded 6 evidence files."
    );

    const draftPdf = await buildPdfBuffer([
      [
        "MASTER SERVICES AGREEMENT (DRAFT - NOT FOR EXECUTION)",
        "Date: 2025-10-28",
        "DRAFT — NOT FOR EXECUTION. Preliminary working copy between Apex Logistics Inc. and Meridian Supply Co.",
        "6. Limitation of Liability. Aggregate liability under this preliminary draft shall not exceed $35,000.00.",
        "Signature: ___________________________  [SIGNATURE PENDING]",
      ].join("\n"),
    ]);

    const signedMsaPdf = await buildPdfBuffer([
      [
        "MASTER SERVICES AGREEMENT (EXECUTED COPY)",
        "Effective Date: 2025-11-15",
        "This Master Services Agreement is entered into between Apex Logistics Inc. ('Provider') and Meridian Supply Co. ('Client').",
        "2. Scope & Invoicing. Provider shall deliver freight routing software milestones per SOW-01. Payment is due Net 30 from invoice date.",
        "4. Acceptance. Milestone deliverables not rejected in writing within 10 business days are deemed accepted.",
      ].join("\n"),
      [
        "8.2 Notice and Cure Period.",
        "Before terminating or filing suit for breach, the aggrieved party must deliver written notice of material breach and allow 15 calendar days after receipt to cure.",
        "10.1 Limitation of Liability.",
        "Except for gross negligence, each party's aggregate liability arising out of this Agreement shall not exceed $40,000.00.",
        "12.1 Governing Law & Venue.",
        "This Agreement shall be governed by the laws of the State of California, with exclusive venue in San Francisco County.",
        "Executed on 2025-11-15. Signed by /s/ Elena Vance (Apex Logistics Inc.) and /s/ Marcus Cole (Meridian Supply Co.).",
      ].join("\n"),
    ]);

    const ledgerCsv = [
      "Date,RecordType,Reference,Description,Amount",
      "2025-12-01,Invoice,INV-201,Milestone 1 Freight API Integration Invoice,$18000.00",
      "2026-01-10,Invoice,INV-202,Milestone 2 Warehouse Dispatch Module Invoice,$15000.00",
      "2026-01-25,Invoice,INV-203,Milestone 3 Customs Reporting Dashboard Invoice,$15000.00",
      "2026-02-02,Payment,WIRE-8841,Wire Payment received from Meridian Supply Co.,$10000.00",
      "2026-02-14,Credit,CM-104,Agreed SLA downtime Credit Memo offset applied,$12500.00",
    ].join("\n");

    const cureNoticeEml = [
      "From: Elena Vance <elena@apexlogistics.example>",
      "To: Marcus Cole <mcole@meridiansupply.example>",
      "Date: Wed, 04 Mar 2026 09:15:00 -0800",
      "Subject: Formal Written Notice of Material Breach & 15-Day Cure Demand (MSA Section 8.2)",
      "Message-ID: <apex-cure-001@apexlogistics.example>",
      "",
      "Marcus,",
      "",
      "Pursuant to Section 8.2 of our executed Master Services Agreement dated 2025-11-15, please accept this as formal written notice of material breach for non-payment of outstanding invoices.",
      "After applying your 2026-02-02 wire payment ($10,000.00) and Credit Memo CM-104 ($12,500.00), the unpaid balance of $25,500.00 remains past due.",
      "Under Section 8.2, Meridian Supply Co. has 15 calendar days from receipt (no later than 2026-03-19) to cure this payment default.",
    ].join("\n");

    const corruptScan = Buffer.from("%PDF-1.4\n%%CORRUPT_TRUNCATED_STREAM_BYTES_0x00FF", "utf8");

    const files: RawUploadFile[] = [
      {
        filename: "01_MSA_Draft_v1_Unsigned.pdf",
        mimeType: "application/pdf",
        buffer: draftPdf,
      },
      {
        filename: "02_Master_Services_Agreement_Executed.pdf",
        mimeType: "application/pdf",
        buffer: signedMsaPdf,
      },
      {
        filename: "03_Billing_And_Credits_Ledger.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(ledgerCsv, "utf8"),
      },
      {
        filename: "04_Email_Cure_Notice_Thread.eml",
        mimeType: "message/rfc822",
        buffer: Buffer.from(cureNoticeEml, "utf8"),
      },
      {
        filename: "05_Email_Cure_Notice_Thread_Copy.eml",
        mimeType: "message/rfc822",
        buffer: Buffer.from(cureNoticeEml, "utf8"),
      },
      {
        filename: "06_Signed_Delivery_Receipt_Corrupt.pdf",
        mimeType: "application/pdf",
        buffer: corruptScan,
      },
    ];

    await processMatterUploads(matterId, files);
    return matterId;
  }

  // Sample 2: Northgate Urgent Deadline + Potential Conflict
  const deadline = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const deadlineIso = deadline.toISOString().slice(0, 10);
  const triageInput = {
    clientName: "Northgate Electrical Contractors",
    opposingParty: "Pacific Harbor Builders LLC",
    opposingAliases: ["Pacific Harbor"],
    jurisdiction: "Washington",
    disputeType: "Construction Subcontract Default Notice",
    hardDeadlineDate: deadlineIso,
    hardDeadlineReason: "Served Notice of Default demanding cure or response within 7 days",
    clientSummary:
      "Pacific Harbor Builders LLC served a Notice of Default claiming $85,000 in delay back-charges. We never signed the revised subcontract schedule and need immediate counsel review before the deadline expires.",
  };
  const triage = evaluateTriage(triageInput, now);
  const matterId = crypto.randomUUID();
  const matter: Matter = {
    id: matterId,
    title: sampleTitle,
    clientName: triageInput.clientName,
    clientEmail: "dispatch@northgate-elec.example",
    opposingParty: triageInput.opposingParty,
    opposingAliases: triageInput.opposingAliases,
    jurisdiction: triageInput.jurisdiction,
    disputeType: triageInput.disputeType,
    claimedAmountCents: 8500000,
    hardDeadlineDate: deadlineIso,
    hardDeadlineReason: triageInput.hardDeadlineReason,
    clientSummary: triageInput.clientSummary,
    stage: triage.initialStage,
    urgency: triage.urgency,
    conflictStatus: triage.conflictStatus,
    conflictNotes: triage.conflictNotes,
    engagementAcknowledged: true,
    extractionProvider: "deterministic",
    ownerUserId,
    isSample: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await createMatter(matter);
  await addStageTiming(matterId, "client_triage", 39000, "client", "Urgent sample triage completed.");
  await addAuditEvent(
    matterId,
    "system",
    "URGENT_CONFLICT_ESCALATION",
    `Auto-escalated at triage: ${triage.urgencyReasons.join("; ")}. ${triage.conflictNotes}`
  );

  const subDraftPdf = await buildPdfBuffer([
    [
      "SUBCONTRACT AGREEMENT (DRAFT - NOT FOR EXECUTION)",
      "Prepared for Northgate Electrical Contractors and Pacific Harbor Builders LLC.",
      "7.2 Notice and Cure. Subcontractor shall receive 10 calendar days written notice of any alleged scheduling breach prior to back-charge assessment.",
      "11.1 Governing Law. This Subcontract is governed by the laws of the State of Washington.",
      "Signature: ___________________________  [SIGNATURE PENDING]",
    ].join("\n"),
  ]);

  const demandEml = [
    "From: Legal <claims@pacificharbor.example>",
    "To: Northgate Electrical <dispatch@northgate-elec.example>",
    `Date: ${now.toUTCString()}`,
    "Subject: URGENT Notice of Default and $85,000 Back-Charge Demand",
    "Message-ID: <phb-demand-99@pacificharbor.example>",
    "",
    "Northgate Electrical Contractors,",
    "",
    `Pacific Harbor Builders LLC assesses $85,000.00 in delay damages. You must respond within 7 days (due by ${deadlineIso}) or we will terminate and call your performance bond.`,
  ].join("\n");

  await processMatterUploads(matterId, [
    {
      filename: "Subcontract_Draft_Unsigned.pdf",
      mimeType: "application/pdf",
      buffer: subDraftPdf,
    },
    {
      filename: "Urgent_Demand_Notice.eml",
      mimeType: "message/rfc822",
      buffer: Buffer.from(demandEml, "utf8"),
    },
  ]);

  return matterId;
}

const globalForSeed = globalThis as unknown as { __jaSeedPromise?: Promise<void> };

export async function ensureSampleCasesSeeded(): Promise<void> {
  await ensureDemoUsersSeeded();
  if ((await listMatters()).length > 0) return;
  if (!globalForSeed.__jaSeedPromise) {
    globalForSeed.__jaSeedPromise = (async () => {
      if ((await listMatters()).length === 0) {
        // The demo client's Apex case is their own private copy.
        const db = await getDb();
        const clientRow = await db.get<{ id: string }>(
          "SELECT id FROM users WHERE email = ? LIMIT 1",
          "client@cascadia.example"
        );
        await createSampleMatterByKey("apex", false, clientRow?.id);
        await createSampleMatterByKey("northgate", false);
      }
    })();
  }
  await globalForSeed.__jaSeedPromise;
}
