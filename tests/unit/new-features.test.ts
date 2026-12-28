import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUserAccount } from "@/lib/auth/auth";
import {
  clearChatMessages,
  createMatter,
  deleteDeadline,
  getMatterWorkspace,
  getMatterWorkspaceForUser,
  insertChatMessage,
  insertDeadline,
  insertDocumentWithPages,
  listChatMessages,
  listDeadlinesByMatter,
  replaceMatterAnalysis,
  resetDbConnectionForTests,
  syncDerivedDeadlines,
  updateDeadline,
} from "@/lib/domain/db";
import type {
  ExtractedFact,
  Matter,
  MatterDeadline,
  UserAccount,
} from "@/lib/domain/types";
import { resolveClientNextSteps } from "@/lib/pipeline/client-steps";
import { generateMatterChatReply } from "@/lib/pipeline/chat-bot";

describe("Next Steps, Deadlines Sync & Grounded Case Chat Bot", () => {
  let tmpDir: string;
  let prevProvider: string | undefined;
  let prevGemini: string | undefined;
  let prevOpenai: string | undefined;
  let prevAnthropic: string | undefined;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ja-features-"));
    process.env.DATA_DIR = tmpDir;
    process.env.JA_DB_PATH = path.join(tmpDir, "features-test.db");
    prevProvider = process.env.AI_PROVIDER;
    prevGemini = process.env.GEMINI_API_KEY;
    prevOpenai = process.env.OPENAI_API_KEY;
    prevAnthropic = process.env.ANTHROPIC_API_KEY;
    process.env.AI_PROVIDER = "deterministic";
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    await resetDbConnectionForTests();
  });

  afterEach(async () => {
    await resetDbConnectionForTests();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.env.AI_PROVIDER = prevProvider;
    if (prevGemini) process.env.GEMINI_API_KEY = prevGemini;
    if (prevOpenai) process.env.OPENAI_API_KEY = prevOpenai;
    if (prevAnthropic) process.env.ANTHROPIC_API_KEY = prevAnthropic;
  });

  async function seedMatter(): Promise<{ matter: Matter; clientUser: UserAccount; attorneyUser: UserAccount }> {
    const now = new Date().toISOString();
    const clientUser = await createUserAccount({
      email: "client@example.com",
      fullName: "Dana Lin",
      password: "StrongPassword123!",
      role: "client",
    });
    const attorneyUser = await createUserAccount({
      email: "counsel@example.com",
      fullName: "Amanda Todd",
      password: "StrongPassword123!",
      role: "attorney",
    });

    const matter: Matter = {
      id: "matter-1",
      title: "Cascadia v. Redwood",
      clientName: "Cascadia Cloud Systems",
      clientEmail: "client@example.com",
      opposingParty: "Redwood Retail",
      opposingAliases: [],
      jurisdiction: "California",
      disputeType: "Breach of Contract",
      claimedAmountCents: 2500000,
      hardDeadlineDate: "2026-06-15",
      hardDeadlineReason: "Small Claims Hearing",
      clientSummary: "Customer withheld milestone payment after delivery.",
      stage: "attorney_review",
      urgency: "critical_deadline",
      conflictStatus: "clear",
      engagementAcknowledged: true,
      extractionProvider: "deterministic",
      curePeriodDays: 10,
      legalPlan: {
        executiveThesis: "ATTORNEY-ONLY-STRATEGY-THESIS",
        winningLeverage: ["Signed MSA"],
        keyVulnerabilities: [],
        steps: [],
      },
      ownerUserId: clientUser.id,
      isSample: false,
      createdAt: now,
      updatedAt: now,
    };

    await createMatter(matter);

    const docId = "doc-msa-1";
    await insertDocumentWithPages(
      {
        id: docId,
        matterId: matter.id,
        filename: "MSA.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1024,
        sha256: "b".repeat(64),
        docKind: "contract",
        ingestionStatus: "parsed_ok",
        pageCount: 1,
        storagePath: path.join(tmpDir, "MSA.pdf"),
        uploadedAt: now,
      },
      [
        {
          id: "page-1",
          documentId: docId,
          pageNumber: 1,
          textContent:
            "Section 7.1 Cure Window: 10 days written notice required. Notice of Default sent on 2026-05-01.",
          readabilityStatus: "parsed_ok",
        },
      ]
    );

    const facts: ExtractedFact[] = [
      {
        id: "fact-notice",
        matterId: matter.id,
        category: "notice",
        elementKey: "notice_and_cure",
        title: "Notice of Default Sent",
        summary: "Written notice of default sent on May 1, 2026.",
        eventDate: "2026-05-01",
        sourceType: "primary_document",
        verificationStatus: "verified_quote",
        anchor: {
          documentId: docId,
          documentName: "MSA.pdf",
          pageNumber: 1,
          verbatimQuote: "Notice of Default sent on 2026-05-01.",
          charStart: 56,
          charEnd: 91,
          matchConfidence: "exact",
        },
        createdAt: now,
      },
      {
        id: "fact-inv",
        matterId: matter.id,
        category: "payment",
        elementKey: "damages_and_caps",
        title: "Unpaid Milestone Invoice",
        summary: "Invoice INV-500 for $25,000.00 remains unpaid.",
        eventDate: "2026-04-15",
        amountCents: 2500000,
        sourceType: "primary_document",
        verificationStatus: "verified_quote",
        createdAt: now,
      },
    ];

    await replaceMatterAnalysis(matter.id, facts, [], [], []);
    return { matter, clientUser, attorneyUser };
  }

  it("synthesizes client next legal steps tailored to deadlines and cure rules", async () => {
    const { matter, clientUser } = await seedMatter();
    await syncDerivedDeadlines(matter, (await getMatterWorkspace(matter.id))!.facts);
    const ws = (await getMatterWorkspaceForUser(matter.id, clientUser))!;
    const steps = resolveClientNextSteps(ws);

    expect(steps.length).toBeGreaterThanOrEqual(4);
    expect(steps.some((s) => s.dueDate === "2026-06-15")).toBe(true);
    expect(steps.some((s) => /10-day/i.test(s.title) || /10 days/i.test(s.checklist.join(" ")))).toBe(true);
    // Client next steps must not expose internal attorney strategy
    expect(JSON.stringify(steps)).not.toContain("ATTORNEY-ONLY-STRATEGY-THESIS");
  });

  it("syncs intake deadlines and computed cure window dates while preserving user deadlines", async () => {
    const { matter } = await seedMatter();
    const facts = (await getMatterWorkspace(matter.id))!.facts;

    const userDl: MatterDeadline = {
      id: "user-dl-1",
      matterId: matter.id,
      title: "Call Witness",
      dueDate: "2026-05-20",
      kind: "custom",
      priority: "normal",
      completed: false,
      source: "user",
      createdAt: new Date().toISOString(),
    };
    await insertDeadline(userDl);

    const synced = await syncDerivedDeadlines(matter, facts);
    expect(synced.some((d) => d.dueDate === "2026-06-15" && d.source === "intake")).toBe(true);
    // 2026-05-01 + 10 curePeriodDays = 2026-05-11
    expect(synced.some((d) => d.dueDate === "2026-05-11" && d.kind === "cure_window")).toBe(true);
    expect(synced.some((d) => d.id === "user-dl-1")).toBe(true);

    // Completing an AI deadline persists across re-sync
    const cureDl = synced.find((d) => d.kind === "cure_window" && d.dueDate === "2026-05-11")!;
    await updateDeadline(matter.id, cureDl.id, { completed: true });
    const reSynced = await syncDerivedDeadlines(matter, facts);
    expect(reSynced.find((d) => d.dueDate === "2026-05-11" && d.kind === "cure_window")?.completed).toBe(true);

    expect(await deleteDeadline(matter.id, "user-dl-1")).toBe(true);
    expect((await listDeadlinesByMatter(matter.id)).some((d) => d.id === "user-dl-1")).toBe(false);
  });

  it("answers user questions in the chat box with grounded citations and user-scoped history", async () => {
    const { matter, clientUser, attorneyUser } = await seedMatter();
    await syncDerivedDeadlines(matter, (await getMatterWorkspace(matter.id))!.facts);

    const clientWs = (await getMatterWorkspaceForUser(matter.id, clientUser))!;
    const deadlineReply = await generateMatterChatReply({
      workspace: clientWs,
      history: [],
      userMessage: "What are my upcoming deadlines?",
      userRole: "client",
      userId: clientUser.id,
    });

    expect(deadlineReply.content).toContain("Jun 15, 2026");
    expect(deadlineReply.content).toContain("May 11, 2026");
    expect(deadlineReply.citations.length).toBeGreaterThan(0);
    expect(deadlineReply.citations[0].documentName).toBe("MSA.pdf");

    // Chat history is isolated per user on the same matter
    await insertChatMessage({
      id: crypto.randomUUID(),
      matterId: matter.id,
      userId: clientUser.id,
      role: "user",
      content: "Client private question",
      createdAt: new Date().toISOString(),
    });
    expect(await listChatMessages(matter.id, clientUser.id)).toHaveLength(1);
    expect(await listChatMessages(matter.id, attorneyUser.id)).toHaveLength(0);

    await clearChatMessages(matter.id, clientUser.id);
    expect(await listChatMessages(matter.id, clientUser.id)).toHaveLength(0);
  });

  it("sends files into the chat and keeps them with that person's conversation", async () => {
    const { matter, clientUser, attorneyUser } = await seedMatter();
    await syncDerivedDeadlines(matter, (await getMatterWorkspace(matter.id))!.facts);
    const ask = async (user: UserAccount, userMessage: string) =>
      generateMatterChatReply({
        workspace: (await getMatterWorkspaceForUser(matter.id, user))!,
        history: [],
        userMessage,
        userRole: user.role,
        userId: user.id,
      });

    const summary = await ask(clientUser, "Please give me a sample PDF I can download");
    expect(summary.attachments).toHaveLength(1);
    expect(summary.attachments![0]).toMatchObject({ format: "pdf", name: "Cascadia v. Redwood - Case Summary.pdf" });
    expect(summary.attachments![0].content).not.toContain("ATTORNEY-ONLY");

    const calendar = await ask(clientUser, "Send me a calendar file");
    expect(calendar.attachments![0].content).toContain("20260615");

    const existing = await ask(clientUser, "Send me the contract");
    expect(existing.attachments).toEqual([{ id: expect.any(String), name: "MSA.pdf", documentId: "doc-msa-1" }]);

    // Papers for a court come from the legal team.
    const paper = await ask(clientUser, "Draft a complaint for me");
    expect(paper.attachments ?? []).toHaveLength(0);
    expect(paper.content).toMatch(/legal team/);
    expect((await ask(attorneyUser, "Draft a complaint for me")).attachments).toHaveLength(1);

    await insertChatMessage({
      id: crypto.randomUUID(),
      matterId: matter.id,
      userId: clientUser.id,
      role: "assistant",
      content: summary.content,
      attachments: summary.attachments,
      createdAt: new Date().toISOString(),
    });
    expect((await listChatMessages(matter.id, clientUser.id))[0].attachments).toEqual(summary.attachments);
    expect(await listChatMessages(matter.id, attorneyUser.id)).toHaveLength(0);
  });
});
