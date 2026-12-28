import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export const DEMO_PASSWORD = "DemoPass123!";

export const DEMO_ACCOUNTS = [
  {
    id: "demo-admin-001",
    email: "admin@demo.local",
    fullName: "Demo Admin",
    role: "admin",
    organization: "LawOffice.Tech Demo",
  },
  {
    id: "demo-attorney-001",
    email: "attorney@demo.local",
    fullName: "Amanda Todd",
    role: "attorney",
    organization: "Pinnacle Collective",
  },
  {
    id: "demo-client-001",
    email: "client@demo.local",
    fullName: "Dana Lin",
    role: "client",
    organization: "Cascadia Cloud Systems LLC",
  },
];

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

async function buildSamplePdf(pages) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  for (const lines of pages) {
    const page = doc.addPage([612, 792]);
    let y = 720;
    lines.forEach((line, i) => {
      page.drawText(line, {
        x: 56,
        y,
        size: i === 0 ? 15 : 11.5,
        font: i === 0 ? bold : font,
        color: rgb(0.1, 0.12, 0.16),
      });
      y -= i === 0 ? 34 : 24;
    });
  }
  return Buffer.from(await doc.save());
}

/** The case file behind the demo. Everything the case shows can be traced to these pages. */
const DEMO_FILES = [
  {
    id: "demo-doc-001",
    filename: "SaaS_Agreement.pdf",
    kind: "contract",
    pages: [
      [
        "SaaS Implementation Agreement",
        "Effective January 10, 2026",
        "Between Cascadia Cloud Systems LLC (Provider) and Redwood Retail Group Inc. (Customer).",
        "Section 3.1 Milestones. Provider will complete Milestone 1 for $20,000 and",
        "Milestone 2 for $18,000.",
        "Section 4.2 Payment. Customer will pay each invoice within 30 days of receipt.",
      ],
      [
        "Terms",
        "Section 8.1 Notice and Cure. Written notice of breach and 15 calendar days to cure",
        "are required before termination.",
        "Section 10.1 Governing Law. Governed by the laws of the State of California.",
        "Signed by Dana Lin for Cascadia Cloud Systems LLC, January 10, 2026.",
        "Signed by R. Hale for Redwood Retail Group Inc., January 10, 2026.",
      ],
    ],
  },
  {
    id: "demo-doc-002",
    filename: "Milestone_Acceptance_Emails.pdf",
    kind: "correspondence",
    pages: [
      [
        "Milestone 1 acceptance",
        "From: R. Hale, Redwood Retail Group Inc.   Date: April 6, 2026",
        "We tested the store integration and accept Milestone 1. Please send the invoice.",
      ],
      [
        "Milestone 2 acceptance",
        "From: R. Hale, Redwood Retail Group Inc.   Date: July 13, 2026",
        "Milestone 2 is approved. The inventory sync is live in all stores.",
      ],
    ],
  },
  {
    id: "demo-doc-003",
    filename: "Invoices_INV-101_and_INV-102.pdf",
    kind: "invoice_ledger",
    pages: [
      [
        "Invoice INV-101",
        "Date: April 8, 2026",
        "Milestone 1, SaaS implementation: $20,000. Due May 8, 2026.",
      ],
      [
        "Invoice INV-102",
        "Date: July 15, 2026",
        "Milestone 2, SaaS implementation: $18,000. Due August 14, 2026.",
      ],
    ],
  },
  {
    id: "demo-doc-004",
    filename: "Notice_of_Breach.pdf",
    kind: "demand_notice",
    pages: [
      [
        "Notice of Breach",
        "December 3, 2026",
        "To: Redwood Retail Group Inc.",
        "Invoices INV-101 and INV-102, totaling $38,000, are past due.",
        "Under Section 8.1 you have 15 calendar days to pay in full.",
      ],
    ],
  },
];

function ensureSchema(db) {
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL,
      organization TEXT,
      avatar_data_url TEXT,
      preferences_json TEXT,
      password_hash TEXT NOT NULL,
      password_algo TEXT NOT NULL DEFAULT 'scrypt-v1',
      is_active INTEGER NOT NULL DEFAULT 1,
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      created_at TEXT NOT NULL,
      last_login_at TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT UNIQUE NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      user_agent TEXT
    );
    CREATE TABLE IF NOT EXISTS matters (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      client_name TEXT NOT NULL,
      client_email TEXT NOT NULL,
      opposing_party TEXT NOT NULL,
      opposing_aliases_json TEXT NOT NULL DEFAULT '[]',
      jurisdiction TEXT NOT NULL,
      dispute_type TEXT NOT NULL,
      claimed_amount_cents BIGINT,
      hard_deadline_date TEXT,
      hard_deadline_reason TEXT,
      client_summary TEXT NOT NULL,
      stage TEXT NOT NULL,
      urgency TEXT NOT NULL,
      conflict_status TEXT NOT NULL,
      conflict_notes TEXT,
      engagement_acknowledged INTEGER NOT NULL DEFAULT 0,
      extraction_provider TEXT NOT NULL DEFAULT 'deterministic',
      governing_law TEXT,
      venue_or_arbitration TEXT,
      cure_period_days INTEGER,
      liability_cap_cents BIGINT,
      legal_plan_json TEXT,
      client_next_steps_json TEXT,
      client_role_json TEXT,
      opposing_party_json TEXT,
      owner_user_id TEXT,
      is_sample INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS matter_access (
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      access_role TEXT NOT NULL,
      granted_at TEXT NOT NULL,
      PRIMARY KEY (matter_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      relative_path TEXT,
      mime_type TEXT NOT NULL,
      size_bytes BIGINT NOT NULL,
      sha256 TEXT NOT NULL,
      doc_kind TEXT NOT NULL,
      ingestion_status TEXT NOT NULL,
      status_note TEXT,
      duplicate_of_doc_id TEXT,
      page_count INTEGER NOT NULL DEFAULT 1,
      unreadable_pages_json TEXT,
      ocr_pages_json TEXT,
      original_path TEXT,
      storage_path TEXT NOT NULL,
      uploaded_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS document_pages (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      page_number INTEGER NOT NULL,
      text_content TEXT NOT NULL,
      readability_status TEXT,
      uncertain_segments_json TEXT,
      email_meta_json TEXT
    );
    CREATE TABLE IF NOT EXISTS facts (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      element_key TEXT,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      event_date TEXT,
      amount_cents BIGINT,
      source_type TEXT NOT NULL,
      verification_status TEXT NOT NULL,
      anchor_json TEXT,
      attorney_note TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dispute_elements (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      element_key TEXT NOT NULL,
      label TEXT NOT NULL,
      status TEXT NOT NULL,
      summary TEXT NOT NULL,
      supporting_fact_ids_json TEXT NOT NULL DEFAULT '[]',
      missing_details_json TEXT NOT NULL DEFAULT '[]'
    );
    CREATE TABLE IF NOT EXISTS contradictions (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      severity TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      related_fact_ids_json TEXT NOT NULL DEFAULT '[]',
      resolved INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS clarification_questions (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      question TEXT NOT NULL,
      reason TEXT NOT NULL,
      related_fact_id TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      client_answer TEXT,
      answered_at TEXT
    );
    CREATE TABLE IF NOT EXISTS audit_events (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      detail TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS pilot_stage_timings (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      stage TEXT NOT NULL,
      duration_ms BIGINT NOT NULL,
      actor TEXT NOT NULL,
      notes TEXT,
      recorded_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS security_audit_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      event_type TEXT NOT NULL,
      target_matter_id TEXT,
      detail TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS auth_rate_limits (
      key TEXT PRIMARY KEY,
      count INTEGER NOT NULL,
      reset_at BIGINT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS matter_deadlines (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      due_date TEXT NOT NULL,
      kind TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'normal',
      description TEXT,
      completed INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'user',
      entry_type TEXT NOT NULL DEFAULT 'official',
      suggestion_status TEXT,
      created_by_user_id TEXT,
      attorney_response_note TEXT,
      related_fact_id TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS matter_chat_messages (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      citations_json TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS analysis_jobs (
      matter_id TEXT PRIMARY KEY REFERENCES matters(id) ON DELETE CASCADE,
      running INTEGER NOT NULL DEFAULT 1,
      phase TEXT NOT NULL,
      started_at TEXT NOT NULL,
      queued_runs INTEGER NOT NULL DEFAULT 0,
      needs_continuation INTEGER NOT NULL DEFAULT 0,
      stall_retries INTEGER NOT NULL DEFAULT 0,
      last_pending_count INTEGER,
      last_scanned_pages INTEGER,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS work_items (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      due_date TEXT,
      ref_type TEXT,
      ref_id TEXT,
      created_by_user_id TEXT,
      completed_by_user_id TEXT,
      completed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS case_messages (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      sender_user_id TEXT NOT NULL,
      sender_name TEXT NOT NULL,
      sender_role TEXT NOT NULL,
      body TEXT NOT NULL,
      attachment_ids_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS matter_drafts (
      id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
      task_type TEXT NOT NULL,
      title TEXT NOT NULL,
      format_style TEXT NOT NULL,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      sections_json TEXT NOT NULL DEFAULT '[]',
      citations_json TEXT NOT NULL DEFAULT '[]',
      provider_used TEXT NOT NULL DEFAULT 'deterministic',
      status TEXT NOT NULL DEFAULT 'draft',
      created_by_user_id TEXT,
      visibility TEXT NOT NULL DEFAULT 'shared',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
}

export async function seedDemoEnvironment(options = {}) {
  const dataDir = path.resolve(options.dataDir || "./data-demo");
  const dbPath = path.resolve(options.dbPath || path.join(dataDir, "demo.db"));
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const db = new DatabaseSync(dbPath);
  // The app may be using the same file.
  db.exec("PRAGMA busy_timeout = 5000");
  try {
    ensureSchema(db);
    const now = new Date().toISOString();

    for (const acc of DEMO_ACCOUNTS) {
      const existing = db
        .prepare("SELECT id FROM users WHERE email = ? LIMIT 1")
        .get(acc.email);
      const pwHash = hashPassword(DEMO_PASSWORD);
      if (existing) {
        db.prepare(
          `UPDATE users SET full_name = ?, role = ?, organization = ?, password_hash = ?, is_active = 1, failed_attempts = 0, locked_until = NULL WHERE id = ?`
        ).run(acc.fullName, acc.role, acc.organization, pwHash, existing.id);
        acc.id = existing.id;
      } else {
        db.prepare(
          `INSERT INTO users (id, email, full_name, role, organization, password_hash, password_algo, is_active, failed_attempts, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'scrypt-v1', 1, 0, ?)`
        ).run(
          acc.id,
          acc.email,
          acc.fullName,
          acc.role,
          acc.organization,
          pwHash,
          now
        );
      }
    }

    const attorney = DEMO_ACCOUNTS[1];
    const client = DEMO_ACCOUNTS[2];
    const sharedMatterId = "demo-matter-shared-001";
    const privateMatterId = "demo-matter-attorney-002";

    // Reset the two demo matters idempotently so reruns leave a clean demo state.
    db.prepare("DELETE FROM matters WHERE id IN (?, ?)").run(
      sharedMatterId,
      privateMatterId
    );

    const legalPlan = {
      executiveThesis:
        "Confidential counsel thesis: Cascadia performed Milestone 1 and 2; Redwood failed to pay $38,000 after written cure notice.",
      winningLeverage: [
        "Executed SaaS Agreement with clear 15-day written cure clause (Section 8.1).",
        "Dated invoice ledger showing $38,000 unpaid balance.",
      ],
      keyVulnerabilities: [
        "Confirm whether written notice of breach was delivered via certified mail.",
      ],
      steps: [
        {
          priority: "immediate",
          title: "Confirm Cure Notice Delivery",
          rationale: "Section 8.1 requires 15 days written notice before termination.",
          actionItems: ["Obtain delivery receipt from client."],
        },
      ],
    };

    const clientSteps = [
      {
        id: "step-demo-1",
        priority: "immediate",
        category: "documentation",
        title: "Locate written breach notice delivery receipt",
        whyItMatters: "Confirms the 15-day notice window under Section 8.1 started on time.",
        checklist: ["Check email sent folder or courier tracking", "Upload proof to File Index"],
        dueDate: "2027-01-15",
        completed: false,
      },
      {
        id: "step-demo-2",
        priority: "this_week",
        category: "preserve_evidence",
        title: "Preserve all Redwood project emails and Slack threads",
        whyItMatters: "Prevents loss of timeline records showing acceptance of deliverables.",
        checklist: ["Export project acceptance emails"],
        completed: true,
      },
    ];

    const clientRoleAssessment = {
      role: "plaintiff",
      source: "user",
      confidence: "high",
      rationale: "Cascadia Cloud Systems LLC is pursuing $38,000 in unpaid SaaS implementation invoices.",
      evidence: [],
      decidedAt: now,
      decidedBy: attorney.fullName,
    };

    const opposingAssessment = {
      name: "Redwood Retail Group Inc.",
      aliases: ["Redwood Retail"],
      source: "user",
      confidence: "high",
      rationale: "Counterparty to the SaaS Implementation Agreement.",
      evidence: [],
      decidedAt: now,
      decidedBy: attorney.fullName,
    };

    db.prepare(
      `INSERT INTO matters (
        id, title, client_name, client_email, opposing_party, opposing_aliases_json,
        jurisdiction, dispute_type, claimed_amount_cents, hard_deadline_date, hard_deadline_reason,
        client_summary, stage, urgency, conflict_status, engagement_acknowledged,
        extraction_provider, governing_law, cure_period_days, legal_plan_json,
        client_next_steps_json, client_role_json, opposing_party_json, owner_user_id,
        is_sample, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'deterministic', ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(
      sharedMatterId,
      "Cascadia Cloud Systems LLC v. Redwood Retail Group Inc.",
      client.organization,
      client.email,
      "Redwood Retail Group Inc.",
      JSON.stringify(["Redwood Retail"]),
      "California",
      "Contract Dispute",
      3800000,
      "2027-02-01",
      "Contractual response deadline following cure notice",
      "Cascadia Cloud Systems LLC built and delivered a store software project for Redwood Retail Group Inc. under a signed January 10, 2026 agreement. Redwood approved both milestones in writing and has not paid the two invoices, which total $38,000.",
      "client_clarification",
      "normal",
      "clear",
      "State of California",
      15,
      JSON.stringify(legalPlan),
      JSON.stringify(clientSteps),
      JSON.stringify(clientRoleAssessment),
      JSON.stringify(opposingAssessment),
      attorney.id,
      now,
      now
    );

    db.prepare(
      `INSERT INTO matter_access (matter_id, user_id, access_role, granted_at) VALUES (?, ?, 'viewer', ?)`
    ).run(sharedMatterId, client.id, now);

    // Private attorney-only matter (not shared with client@demo.local)
    db.prepare(
      `INSERT INTO matters (
        id, title, client_name, client_email, opposing_party, opposing_aliases_json,
        jurisdiction, dispute_type, claimed_amount_cents, client_summary, stage,
        urgency, conflict_status, engagement_acknowledged, extraction_provider,
        owner_user_id, is_sample, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, '[]', 'Washington', 'Vendor Dispute', 2450000, ?, 'attorney_review', 'high', 'potential_conflict', 1, 'deterministic', ?, 1, ?, ?)`
    ).run(
      privateMatterId,
      "Apex Logistics Inc. v. Meridian Supply Co.",
      "Apex Logistics Inc.",
      "ops@apex.example",
      "Meridian Supply Co.",
      "Private attorney matter not shared with the demo client account.",
      attorney.id,
      now,
      now
    );

    // Real PDFs, so every footnote opens the page it came from
    const origDir = path.join(dataDir, "originals", sharedMatterId);
    const workDir = path.join(dataDir, "working", sharedMatterId);
    fs.mkdirSync(origDir, { recursive: true });
    fs.mkdirSync(workDir, { recursive: true });
    for (const file of DEMO_FILES) {
      const buffer = await buildSamplePdf(file.pages);
      const sha = crypto.createHash("sha256").update(buffer).digest("hex");
      const storedName = `${sha.slice(0, 12)}_${file.filename}`;
      const origPath = path.join(origDir, storedName);
      const workPath = path.join(workDir, storedName);
      fs.writeFileSync(origPath, buffer);
      fs.writeFileSync(workPath, buffer);
      db.prepare(
        `INSERT INTO documents (
          id, matter_id, filename, relative_path, mime_type, size_bytes, sha256,
          doc_kind, ingestion_status, page_count, original_path, storage_path, uploaded_at
        ) VALUES (?, ?, ?, ?, 'application/pdf', ?, ?, ?, 'parsed_ok', ?, ?, ?, ?)`
      ).run(
        file.id, sharedMatterId, file.filename, file.filename, buffer.length, sha,
        file.kind, file.pages.length, origPath, workPath, now
      );
      file.pages.forEach((lines, i) =>
        db.prepare(
          `INSERT INTO document_pages (id, document_id, page_number, text_content, readability_status)
           VALUES (?, ?, ?, ?, 'parsed_ok')`
        ).run(`${file.id}-page-${i + 1}`, file.id, i + 1, lines.join("\n"))
      );
    }

    /** Finds the quote in its file, so the highlight always lands on real text. */
    const quote = (documentId, verbatimQuote) => {
      const file = DEMO_FILES.find((f) => f.id === documentId);
      const page = file.pages.findIndex((lines) => lines.join("\n").includes(verbatimQuote));
      if (page < 0) throw new Error(`Demo quote not found: ${verbatimQuote}`);
      const charStart = file.pages[page].join("\n").indexOf(verbatimQuote);
      return {
        documentId,
        documentName: file.filename,
        pageNumber: page + 1,
        verbatimQuote,
        charStart,
        charEnd: charStart + verbatimQuote.length,
        matchConfidence: "exact",
      };
    };
    const anchor = quote("demo-doc-001", "Section 8.1 Notice and Cure. Written notice of breach and 15 calendar days to cure");

    const addFact = db.prepare(
      `INSERT INTO facts (id, matter_id, category, title, summary, event_date, source_type, verification_status, anchor_json, attorney_note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const facts = [
      ["demo-fact-003", "signature", "Agreement signed", "Both companies signed the implementation agreement on January 10, 2026.", "2026-01-10", quote("demo-doc-001", "Signed by R. Hale for Redwood Retail Group Inc., January 10, 2026.")],
      ["demo-fact-001", "contract_term", "Notice and time to pay", "The agreement requires written notice of a breach and 15 days to fix it.", null, anchor, "Internal counsel note: verify certified mail receipt before filing."],
      ["demo-fact-004", "event", "Milestone 1 accepted", "Redwood tested the store integration and accepted Milestone 1 in writing.", "2026-04-06", quote("demo-doc-002", "We tested the store integration and accept Milestone 1.")],
      ["demo-fact-005", "payment", "Invoice INV-101 sent", "Invoice INV-101 for $20,000 was due on May 8, 2026.", "2026-04-08", quote("demo-doc-003", "Milestone 1, SaaS implementation: $20,000. Due May 8, 2026.")],
      ["demo-fact-006", "event", "Milestone 2 accepted", "Redwood approved Milestone 2 and confirmed the inventory sync was live in all stores.", "2026-07-13", quote("demo-doc-002", "Milestone 2 is approved. The inventory sync is live in all stores.")],
      ["demo-fact-007", "payment", "Invoice INV-102 sent", "Invoice INV-102 for $18,000 was due on August 14, 2026.", "2026-07-15", quote("demo-doc-003", "Milestone 2, SaaS implementation: $18,000. Due August 14, 2026.")],
      ["demo-fact-008", "notice", "Notice of breach sent", "Cascadia sent a written notice that $38,000 was past due and gave 15 days to pay.", "2026-12-03", quote("demo-doc-004", "Invoices INV-101 and INV-102, totaling $38,000, are past due.")],
    ];
    for (const [id, category, title, summary, date, source, note] of facts) {
      addFact.run(id, sharedMatterId, category, title, summary, date, "primary_document", "verified_quote", JSON.stringify(source), note ?? null, now);
    }
    addFact.run(
      "demo-fact-002", sharedMatterId, "damages", "Unpaid invoices",
      "Invoices INV-101 and INV-102 remain unpaid.", null, "primary_document", "attorney_approved", null, null, now
    );

    const addElement = db.prepare(
      `INSERT INTO dispute_elements (id, matter_id, element_key, label, status, summary, supporting_fact_ids_json, missing_details_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const elements = [
      ["formation", "1. Agreement", "supported", "Both sides signed the agreement.", ["demo-fact-003"], []],
      ["performance", "2. Work completed", "supported", "Redwood accepted both milestones in writing.", ["demo-fact-004", "demo-fact-006"], []],
      ["breach", "3. Missed payment", "supported", "Both invoices are past due.", ["demo-fact-005", "demo-fact-007"], []],
      ["notice_and_cure", "4. Notice of breach", "partial_or_disputed", "The notice was written, and proof that it was delivered is missing.", ["demo-fact-008"], ["Upload proof that the December 3 notice was delivered."]],
      ["damages_and_caps", "5. Amount owed", "partial_or_disputed", "The invoices show the amount. Bank records would confirm nothing was paid.", ["demo-fact-002"], ["Upload bank statements showing the invoices were not paid."]],
    ];
    for (const [key, label, status, summary, factIds, missing] of elements) {
      addElement.run(`demo-element-${key}`, sharedMatterId, key, label, status, summary, JSON.stringify(factIds), JSON.stringify(missing));
    }

    db.prepare(
      `INSERT INTO work_items (id, matter_id, kind, title, detail, status, due_date, created_by_user_id, created_at, updated_at)
       VALUES (?, ?, 'missing_documents', 'Upload proof the notice was delivered', 'A courier receipt or an email confirmation both work.', 'awaiting_client', '2027-01-08', ?, ?, ?)`
    ).run("demo-work-001", sharedMatterId, attorney.id, now, now);
    db.prepare(
      `INSERT INTO work_items (id, matter_id, kind, title, detail, status, due_date, created_by_user_id, created_at, updated_at)
       VALUES (?, ?, 'confirm_venue', 'Confirm the court', 'The agreement names California law and no court. Choose where a complaint would be filed.', 'awaiting_attorney', '2027-01-20', ?, ?, ?)`
    ).run("demo-work-002", sharedMatterId, attorney.id, now, now);

    const hello = db.prepare(
      `INSERT INTO case_messages (id, matter_id, sender_user_id, sender_name, sender_role, body, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    const ago = (hours) => new Date(Date.now() - hours * 3_600_000).toISOString();
    hello.run("demo-msg-001", sharedMatterId, client.id, client.fullName, "client", "Hello Amanda, I added the invoices and the acceptance emails. Is anything else needed?", ago(26));
    hello.run("demo-msg-002", sharedMatterId, attorney.id, attorney.fullName, "attorney", "Thank you, Dana. Please look for the delivery receipt for the December 3 notice. That is the main item missing.", ago(3));

    db.prepare(
      `INSERT INTO facts (id, matter_id, category, title, summary, source_type, verification_status, created_at)
       VALUES (?, ?, 'event', 'Rejected Speculative Inference', 'Internal rejected note that should never appear in Client View.', 'ai_inference', 'attorney_rejected', ?)`
    ).run("demo-fact-rejected", sharedMatterId, now);

    db.prepare(
      `INSERT INTO clarification_questions (id, matter_id, question, reason, related_fact_id, status)
       VALUES (?, ?, 'Did you send the December 3 notice of breach by email or certified mail?', 'The agreement counts the 15 days from when the notice was delivered.', 'demo-fact-001', 'pending')`
    ).run("demo-q-001", sharedMatterId);

    // Deadlines: 1 official, 1 client personal, 1 pending client suggestion
    db.prepare(
      `INSERT INTO matter_deadlines (id, matter_id, title, due_date, kind, priority, description, completed, source, entry_type, created_by_user_id, created_at)
       VALUES (?, ?, 'Cure Period Response Cutoff', '2027-02-01', 'cure_window', 'critical', 'Last day to respond after the notice of breach.', 0, 'user', 'official', ?, ?)`
    ).run("demo-dl-official", sharedMatterId, attorney.id, now);

    db.prepare(
      `INSERT INTO matter_deadlines (id, matter_id, title, due_date, kind, priority, description, completed, source, entry_type, created_by_user_id, created_at)
       VALUES (?, ?, 'Upload signed delivery receipt', '2027-01-12', 'custom', 'high', 'Personal reminder to upload courier receipt.', 0, 'user', 'client_personal', ?, ?)`
    ).run("demo-dl-personal", sharedMatterId, client.id, now);

    db.prepare(
      `INSERT INTO matter_deadlines (id, matter_id, title, due_date, kind, priority, description, completed, source, entry_type, suggestion_status, created_by_user_id, created_at)
       VALUES (?, ?, 'Proposed Settlement Conference', '2027-02-18', 'hearing', 'normal', 'Client suggested adding tentative mediation date.', 0, 'user', 'client_suggestion', 'pending_review', ?, ?)`
    ).run("demo-dl-suggestion", sharedMatterId, client.id, now);

    // Drafts: 1 attorney_only + 1 shared
    db.prepare(
      `INSERT INTO matter_drafts (id, matter_id, task_type, title, format_style, metadata_json, sections_json, citations_json, provider_used, status, created_by_user_id, visibility, created_at, updated_at)
       VALUES (?, ?, 'objective_memorandum', 'Confidential Case Assessment Memo', 'memo_header', '{}', ?, ?, 'deterministic', 'draft', ?, 'attorney_only', ?, ?)`
    ).run(
      "demo-draft-private",
      sharedMatterId,
      JSON.stringify([
        {
          id: "sec-1",
          heading: "I. QUESTIONS PRESENTED",
          body: "Internal attorney-only evaluation of breach and cure compliance.",
        },
      ]),
      JSON.stringify([anchor]),
      attorney.id,
      now,
      now
    );

    db.prepare(
      `INSERT INTO matter_drafts (id, matter_id, task_type, title, format_style, metadata_json, sections_json, citations_json, provider_used, status, created_by_user_id, visibility, created_at, updated_at)
       VALUES (?, ?, 'persuasive_demand_letter', 'Demand Letter to Redwood Retail Group Inc.', 'letterhead', '{}', ?, ?, 'deterministic', 'ready_for_submission', ?, 'shared', ?, ?)`
    ).run(
      "demo-draft-shared",
      sharedMatterId,
      JSON.stringify([
        {
          id: "sec-1",
          heading: "I. DEMAND FOR PAYMENT ($38,000.00)",
          body: "Pursuant to the SaaS Implementation Agreement, demand is hereby made for $38,000.00 within 15 calendar days.",
        },
      ]),
      JSON.stringify([anchor]),
      attorney.id,
      now,
      now
    );

    db.prepare(
      `INSERT INTO audit_events (id, matter_id, actor, action, detail, created_at)
       VALUES (?, ?, 'system', 'DEMO_WORKSPACE_SEEDED', 'Demo workspace initialized for Admin, Attorney, and Client views.', ?)`
    ).run("demo-audit-001", sharedMatterId, now);

    return { dbPath, dataDir, accounts: DEMO_ACCOUNTS };
  } finally {
    db.close();
  }
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));

if (isDirectRun) {
  const result = await seedDemoEnvironment({
    dataDir: process.env.DATA_DIR || "./data-demo",
    dbPath: process.env.JA_DB_PATH || "./data-demo/demo.db",
  });
  console.log("Seeded local demo database:", result.dbPath);
  console.log(`Shared password for all demo accounts: ${DEMO_PASSWORD}`);
  for (const a of result.accounts) {
    console.log(` - ${a.role.padEnd(8)} | ${a.email}`);
  }
}
