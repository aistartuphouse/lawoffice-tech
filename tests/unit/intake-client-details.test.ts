import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createUserAccount } from "@/lib/auth/auth";
import { getMatterWorkspace, resetDbConnectionForTests } from "@/lib/domain/db";
import type { UserAccount } from "@/lib/domain/types";

let mockCurrentUser: UserAccount | null = null;

vi.mock("@/lib/auth/api-guard", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth/api-guard")>(
    "@/lib/auth/api-guard"
  );
  return {
    ...actual,
    requireApiUser: async () => {
      if (!mockCurrentUser) {
        return {
          error: new Response(JSON.stringify({ error: "Auth required" }), {
            status: 401,
            headers: { "Content-Type": "application/json" },
          }),
        };
      }
      return { user: mockCurrentUser };
    },
  };
});

import { POST as createMatterPost } from "@/app/api/matters/route";

describe("POST /api/matters explicit client details", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ja-intake-"));
    process.env.DATA_DIR = tmpDir;
    process.env.JA_DB_PATH = path.join(tmpDir, "intake-test.db");
    await resetDbConnectionForTests();
    mockCurrentUser = null;
  });

  afterEach(async () => {
    await resetDbConnectionForTests();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("requires explicit clientName and never falls back to attorney identity", async () => {
    mockCurrentUser = await createUserAccount({
      email: "counsel@pinnacle.example",
      fullName: "Amanda Todd",
      organization: "Pinnacle Law PLLC",
      password: "Password123!",
      role: "attorney",
    });

    const missingRes = await createMatterPost(
      new Request("https://app.example.com/api/matters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          opposingParty: "Meridian Supply Co.",
          engagementAcknowledged: true,
        }),
      })
    );
    expect(missingRes.status).toBe(400);

    const invalidEmailRes = await createMatterPost(
      new Request("https://app.example.com/api/matters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          intakeFor: "client",
          clientName: "Apex Logistics Inc.",
          clientEmail: "not-an-email",
          opposingParty: "Meridian Supply Co.",
          engagementAcknowledged: true,
        }),
      })
    );
    expect(invalidEmailRes.status).toBe(400);

    const okRes = await createMatterPost(
      new Request("https://app.example.com/api/matters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          intakeFor: "client",
          clientName: "Apex Logistics Inc.",
          opposingParty: "Meridian Supply Co.",
          engagementAcknowledged: true,
        }),
      })
    );
    expect(okRes.status).toBe(201);
    const data = (await okRes.json()) as {
      matter: {
        id: string;
        title: string;
        clientName: string;
        clientEmail: string;
        ownerUserId?: string;
      };
    };
    expect(data.matter.clientName).toBe("Apex Logistics Inc.");
    expect(data.matter.clientEmail).toBe("");
    expect(data.matter.title).toBe("Apex Logistics Inc. v. Meridian Supply Co.");
    expect(data.matter.ownerUserId).toBe(mockCurrentUser.id);

    const ws = await getMatterWorkspace(data.matter.id);
    expect(ws?.auditEvents.some((e) => e.actor === "attorney" && e.action === "TRIAGE_SUBMITTED")).toBe(true);
  });

  it("allows a client account holder to create a case for their own client without leaking account details", async () => {
    mockCurrentUser = await createUserAccount({
      email: "advisor@service.example",
      fullName: "Jordan Advisor",
      organization: "Advisor Consulting",
      password: "Password123!",
      role: "client",
    });

    const missingRes = await createMatterPost(
      new Request("https://app.example.com/api/matters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          intakeFor: "client",
          opposingParty: "Vendor Corp",
        }),
      })
    );
    expect(missingRes.status).toBe(400);

    const okRes = await createMatterPost(
      new Request("https://app.example.com/api/matters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          intakeFor: "client",
          clientName: "Harbor Bakery LLC",
          clientEmail: "owner@harborbakery.example",
          opposingParty: "Vendor Corp",
          engagementAcknowledged: true,
        }),
      })
    );
    expect(okRes.status).toBe(201);
    const data = (await okRes.json()) as {
      matter: {
        title: string;
        clientName: string;
        clientEmail: string;
        ownerUserId?: string;
      };
    };
    expect(data.matter.clientName).toBe("Harbor Bakery LLC");
    expect(data.matter.clientEmail).toBe("owner@harborbakery.example");
    expect(data.matter.title).toBe("Harbor Bakery LLC v. Vendor Corp");
    expect(data.matter.ownerUserId).toBe(mockCurrentUser.id);
  });

  it("defaults to account holder details when intakeFor is self", async () => {
    mockCurrentUser = await createUserAccount({
      email: "dana@cascadia.example",
      fullName: "Dana Lin",
      organization: "Cascadia Cloud Systems LLC",
      password: "Password123!",
      role: "client",
    });

    const okRes = await createMatterPost(
      new Request("https://app.example.com/api/matters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          intakeFor: "self",
          opposingParty: "Redwood Retail Group Inc.",
          engagementAcknowledged: true,
        }),
      })
    );
    expect(okRes.status).toBe(201);
    const data = (await okRes.json()) as {
      matter: { clientName: string; clientEmail: string };
    };
    expect(data.matter.clientName).toBe("Cascadia Cloud Systems LLC");
    expect(data.matter.clientEmail).toBe("dana@cascadia.example");
  });
});
