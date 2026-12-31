import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createUserAccount } from "@/lib/auth/auth";
import {
  createMatter,
  getMatterWorkspaceForUser,
  grantMatterAccess,
  insertDocumentWithPages,
  replaceMatterAnalysis,
  resetDbConnectionForTests,
} from "@/lib/domain/db";
import type { Matter, MatterWorkspace, UserAccount } from "@/lib/domain/types";
import { setMailTransport, type Mail } from "@/lib/notify/mail";
import { makeWorkspace, quoted } from "./workspace";

const ENV = [
  "JA_DB_PATH", "DATA_DIR", "AI_PROVIDER", "ANTHROPIC_API_KEY", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_ALLOW_LIVE",
  "OUTBOUND_MAIL_ENABLED", "REMINDERS_ENABLED", "RESEND_API_KEY", "MAIL_FROM", "REMINDER_FROM_EMAIL", "SUPPORT_EMAIL",
  "LIKELIHOOD_VALIDATED_METHOD",
];

/** A made-up case in a database of its own, with a stand-in for the mail service. */
export async function startCase() {
  const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "server-case-"));
  for (const k of ENV) delete process.env[k];
  Object.assign(process.env, { JA_DB_PATH: path.join(dir, "test.db"), DATA_DIR: dir, AI_PROVIDER: "deterministic" });
  await resetDbConnectionForTests();
  const account = (name: string, role: UserAccount["role"]) =>
    createUserAccount({ email: `${name.split(" ")[0].toLowerCase()}@example.com`, role, fullName: name, password: "Str0ngPass123!" });
  const people = {
    client: await account("Dana Lin", "client"),
    otherClient: await account("Leo Tran", "client"),
    attorney: await account("Amanda Todd", "attorney"),
    secondAttorney: await account("Ben Okafor", "attorney"),
    outsider: await account("Olga Outside", "attorney"),
    staff: await account("Sam Paralegal", "staff"),
    admin: await account("Ada Admin", "admin"),
  };
  const now = new Date().toISOString();
  const matter: Matter = await createMatter({
    id: "m1", title: "Lin v. Redwood Group", titleSource: "auto", clientName: "Dana Lin", clientEmail: people.client.email,
    opposingParty: "Redwood Group", opposingAliases: [], jurisdiction: "Nevada", disputeType: "Contract Dispute",
    clientSummary: "Redwood did not pay two invoices after accepting the work.", stage: "attorney_review", urgency: "normal",
    conflictStatus: "clear", engagementAcknowledged: true, extractionProvider: "deterministic",
    ownerUserId: people.attorney.id, isSample: false, createdAt: now, updatedAt: now,
  });
  await grantMatterAccess("m1", people.client.id, "viewer");
  await grantMatterAccess("m1", people.secondAttorney.id, "attorney");
  await grantMatterAccess("m1", people.staff.id, "staff");

  const files = {
    "contract.pdf": "SERVICES AGREEMENT between the parties. The parties agree to these terms. Signed March 3, 2024. Redwood shall pay each invoice within 30 days.",
    "reply.pdf": "From: Redwood Subject: Delivery Dear Dana, the delivery on May 2, 2024 was late and we reject the work. Regards",
  };
  const ws = makeWorkspace(files);
  for (const d of ws.documents) {
    await insertDocumentWithPages(
      { ...d, uploadedByUserId: d.filename === "contract.pdf" ? people.client.id : people.attorney.id },
      ws.pagesByDocument[d.id]
    );
  }
  await replaceMatterAnalysis(
    "m1",
    [
      quoted(ws, "contract.pdf", "Signed March 3, 2024", { id: "f1", title: "Agreement signed", eventDate: "2024-03-03" }),
      quoted(ws, "reply.pdf", "the delivery on May 2, 2024 was late", { id: "f2", title: "Late delivery claimed", eventDate: "2024-05-02" }),
    ],
    [
      { id: "e1", matterId: "m1", elementKey: "formation", label: "1. Agreement", status: "supported", summary: "The parties signed an agreement.", supportingFactIds: ["f1"], missingDetails: [] },
      { id: "e2", matterId: "m1", elementKey: "damages", label: "2. Damages", status: "missing_evidence", summary: "No record of the amount.", supportingFactIds: [], missingDetails: ["bank statements"] },
    ] as MatterWorkspace["elements"],
    [],
    []
  );

  const outbox: Array<Mail & { from: string }> = [];
  return {
    ...people,
    matter,
    dir,
    outbox,
    view: async (user: UserAccount) => (await getMatterWorkspaceForUser("m1", user)) as MatterWorkspace,
    params: <T extends object>(extra?: T) => ({ params: Promise.resolve({ id: "m1", ...(extra as T) }) }),
    send: (method: string, body?: unknown, headers: Record<string, string> = {}) =>
      new Request("https://app.example.com/api", {
        method,
        headers: { "Content-Type": "application/json", ...headers },
        body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
      }),
    /** Turns mail on, with nothing leaving this computer. */
    mail(fail?: (m: Mail) => boolean) {
      process.env.OUTBOUND_MAIL_ENABLED = "true";
      setMailTransport(async (m) => {
        if (fail?.(m)) throw new Error("Mailbox unavailable");
        outbox.push(m);
      });
    },
    async stop() {
      setMailTransport(null);
      await resetDbConnectionForTests();
      for (const k of ENV) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

export type TestCase = Awaited<ReturnType<typeof startCase>>;
