import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createUserAccount } from "@/lib/auth/auth";
import {
  createMatter,
  getMatter,
  resetDbConnectionForTests,
  updateMatterFields,
} from "@/lib/domain/db";
import type { DocumentPage, Matter, UploadedDocument, UserAccount } from "@/lib/domain/types";
import {
  buildMatterUpdateForOpposingParty,
  parseOpposingPartyResponse,
  PENDING_OPPOSING_PARTY,
} from "@/lib/pipeline/opposing-party";

let mockCurrentUser: UserAccount | null = null;

vi.mock("@/lib/auth/auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth/auth")>(
    "@/lib/auth/auth"
  );
  return {
    ...actual,
    getCurrentUser: async () => mockCurrentUser,
  };
});

import { POST as opposingPartyPost } from "@/app/api/matters/[id]/opposing-party/route";
import { POST as nextStepsPost } from "@/app/api/matters/[id]/next-steps/route";

function makeSampleMatter(ownerUserId: string): Matter {
  const now = new Date().toISOString();
  return {
    id: "m-opposing-1",
    title: "Nikky Kho — New Case Matter",
    clientName: "Nikky Kho",
    clientEmail: "nikky@example.com",
    opposingParty: PENDING_OPPOSING_PARTY,
    opposingAliases: [],
    jurisdiction: "Nevada",
    disputeType: "Contract Dispute",
    clientSummary: "Breach of contractor agreement.",
    stage: "attorney_review",
    urgency: "normal",
    conflictStatus: "clear",
    engagementAcknowledged: true,
    extractionProvider: "gemini",
    ownerUserId,
    isSample: false,
    createdAt: now,
    updatedAt: now,
  };
}

describe("Opposing Party auto-detection, decisions, and AI next steps", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ja-opp-"));
    process.env.DATA_DIR = tmpDir;
    process.env.JA_DB_PATH = path.join(tmpDir, "opp-test.db");
    await resetDbConnectionForTests();
    mockCurrentUser = await createUserAccount({
      email: "user@example.com",
      fullName: "Nikky Kho",
      password: "Password123!",
      role: "attorney",
    });
  });

  afterEach(async () => {
    await resetDbConnectionForTests();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it("parses AI opposing party candidates, verifies quotes, and updates matter title & conflicts", () => {
    const matter = makeSampleMatter(mockCurrentUser!.id);
    const docs: UploadedDocument[] = [
      {
        id: "doc-1",
        matterId: matter.id,
        filename: "Agreement.pdf",
        mimeType: "application/pdf",
        sizeBytes: 100,
        sha256: "abc",
        docKind: "contract",
        ingestionStatus: "parsed_ok",
        pageCount: 1,
        storagePath: "/tmp/doc-1",
        uploadedAt: matter.createdAt,
      },
    ];
    const pages: Record<string, DocumentPage[]> = {
      "doc-1": [
        {
          id: "p-1",
          documentId: "doc-1",
          pageNumber: 1,
          textContent: "Contractor Agreement between Nikky Kho and Pacific Harbor Builders LLC.",
        },
      ],
    };

    // Rejects naming the client as the opposing party
    expect(
      parseOpposingPartyResponse(
        { opposingParty: "Nikky Kho", confidence: "high" },
        matter,
        docs,
        pages,
        "gemini"
      )
    ).toBeNull();

    const parsed = parseOpposingPartyResponse(
      {
        opposingParty: "Pacific Harbor Builders LLC",
        opposingAliases: ["Pacific Harbor", "Nikky Kho"],
        confidence: "high",
        rationale: "Named counterparty in the contractor agreement.",
        evidence: [
          {
            documentId: "doc-1",
            pageNumber: 1,
            verbatimQuote: "Pacific Harbor Builders LLC",
          },
        ],
      },
      matter,
      docs,
      pages,
      "gemini"
    );

    expect(parsed).not.toBeNull();
    expect(parsed?.name).toBe("Pacific Harbor Builders LLC");
    expect(parsed?.aliases).toEqual(["Pacific Harbor"]);
    expect(parsed?.confidence).toBe("high");
    expect(parsed?.evidence).toHaveLength(1);

    const patch = buildMatterUpdateForOpposingParty(matter, parsed!);
    expect(patch.opposingParty).toBe("Pacific Harbor Builders LLC");
    expect(patch.title).toBe("Nikky Kho v. Pacific Harbor Builders LLC");
    // Triggers firm conflict register check for the newly discovered counterparty
    expect(patch.conflictStatus).toBe("potential_conflict");
  });

  it("lets the user confirm or edit the opposing party via POST /api/matters/:id/opposing-party", async () => {
    const matter = await createMatter(makeSampleMatter(mockCurrentUser!.id));
    await updateMatterFields(matter.id, {
      opposingParty: "Julien Blanc",
      opposingPartyAssessment: {
        name: "Julien Blanc",
        aliases: [],
        source: "ai",
        confidence: "high",
        rationale: "Identified as counterparty.",
        evidence: [],
        provider: "gemini",
        decidedAt: new Date().toISOString(),
      },
    });

    const confirmRes = await opposingPartyPost(
      new Request(`https://app.example.com/api/matters/${matter.id}/opposing-party`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: true }),
      }),
      { params: Promise.resolve({ id: matter.id }) }
    );
    expect(confirmRes.status).toBe(200);
    expect((await getMatter(matter.id))?.opposingPartyAssessment?.source).toBe("user");
    expect((await getMatter(matter.id))?.opposingPartyAssessment?.decidedBy).toBe("Nikky Kho");

    const editRes = await opposingPartyPost(
      new Request(`https://app.example.com/api/matters/${matter.id}/opposing-party`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          opposingParty: "Julien Blanc LLC",
          opposingAliases: "Self Transcendence LLC, Julien Blanc",
        }),
      }),
      { params: Promise.resolve({ id: matter.id }) }
    );
    expect(editRes.status).toBe(200);
    const updated = await getMatter(matter.id);
    expect(updated?.opposingParty).toBe("Julien Blanc LLC");
    expect(updated?.opposingAliases).toEqual(["Self Transcendence LLC", "Julien Blanc"]);
  });

  it("forbids clients from modifying opposing party via POST /api/matters/:id/opposing-party", async () => {
    const client = await createUserAccount({
      email: "readonly-client@example.com",
      fullName: "Client User",
      password: "Password123!",
      role: "client",
    });
    const matter = await createMatter(makeSampleMatter(client.id));
    mockCurrentUser = client;

    const res = await opposingPartyPost(
      new Request(`https://app.example.com/api/matters/${matter.id}/opposing-party`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ opposingParty: "Someone Else" }),
      }),
      { params: Promise.resolve({ id: matter.id }) }
    );
    expect(res.status).toBe(403);
  });

  it("returns 400 from POST /api/matters/:id/next-steps when no AI provider is configured", async () => {
    const prevProvider = process.env.AI_PROVIDER;
    const prevGemini = process.env.GEMINI_API_KEY;
    const prevOpenAi = process.env.OPENAI_API_KEY;
    const prevAnthropic = process.env.ANTHROPIC_API_KEY;
    try {
      process.env.AI_PROVIDER = "deterministic";
      delete process.env.GEMINI_API_KEY;
      delete process.env.OPENAI_API_KEY;
      delete process.env.ANTHROPIC_API_KEY;

      const matter = await createMatter(makeSampleMatter(mockCurrentUser!.id));
      const res = await nextStepsPost(
        new Request(`https://app.example.com/api/matters/${matter.id}/next-steps`, {
          method: "POST",
        }),
        { params: Promise.resolve({ id: matter.id }) }
      );
      expect(res.status).toBe(400);
    } finally {
      if (prevProvider === undefined) delete process.env.AI_PROVIDER;
      else process.env.AI_PROVIDER = prevProvider;
      if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini;
      if (prevOpenAi !== undefined) process.env.OPENAI_API_KEY = prevOpenAi;
      if (prevAnthropic !== undefined) process.env.ANTHROPIC_API_KEY = prevAnthropic;
    }
  });
});
