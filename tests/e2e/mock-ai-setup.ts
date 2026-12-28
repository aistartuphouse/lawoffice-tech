import http from "node:http";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

let server: http.Server | null = null;
let injectedTransient503 = false;

export default async function globalSetup() {
  injectedTransient503 = false;
  // Sign-up limits are kept in the test database, so earlier runs would use them up.
  const db = new DatabaseSync(path.resolve("./data-e2e/e2e.db"));
  db.exec("PRAGMA busy_timeout = 5000");
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'auth_rate_limits'").get()) {
    db.exec("DELETE FROM auth_rate_limits");
  }
  db.close();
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

      let jsonOutput: unknown;
      if (promptText.includes("Scan every page of this PDF working copy")) {
        // Simulate one transient upstream 503 so E2E verifies silent short-delay retry
        if (!injectedTransient503) {
          injectedTransient503 = true;
          res.writeHead(503, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: { message: "transient 503 upstream overload" } }));
          return;
        }
        jsonOutput = {
          docKind: "contract",
          pages: [
            {
              pageNumber: 1,
              status: "parsed_ok",
              textContent:
                "MASTER SERVICES AGREEMENT (EXECUTED COPY)\nEffective Date: 2026-01-15. Signed and executed by /s/ Amanda Todd.",
            },
            {
              pageNumber: 2,
              status: "parsed_ok",
              textContent:
                "7.1 Cure Window. Prior to termination, give 10 calendar days written notice to cure.\n9.2 Governing Law. Governed by the laws of the State of Washington.",
            },
          ],
          unreadablePages: [],
        };
      } else if (promptText.includes("Scan and parse this working copy file")) {
        const isAgreementTxt = promptText.includes("SaaS_Agreement.txt");
        jsonOutput = {
          docKind: isAgreementTxt ? "contract" : "invoice_ledger",
          pages: [
            {
              pageNumber: 1,
              status: "parsed_ok",
              textContent: isAgreementTxt
                ? "SAAS IMPLEMENTATION AGREEMENT\nEffective as of 2026-01-10. Executed and signed by /s/ Dana Lin.\n8.1 Notice and Cure. Before terminating, written notice of material breach and 15 calendar days to cure is required.\n10.1 Governing Law. Governed by the laws of the State of California."
                : "Date,RecordType,Reference,Description,Amount\n2026-02-01,Invoice,INV-201,Initial Fleet Integration,$15000.00\n2026-02-18,Invoice,INV-202,Final Go-Live Balance,$9500.00",
            },
          ],
          unreadablePages: [],
        };
      } else if (promptText.includes("Identify the primary OPPOSING PARTY")) {
        const anyDocMatch = promptText.match(/\[DOC id="([^"]+)"/);
        jsonOutput = {
          opposingParty: "Meridian Supply Co.",
          opposingAliases: ["Meridian Supply"],
          confidence: "high",
          rationale: "Meridian Supply Co. is the counterparty named across the contract and billing records.",
          evidence: anyDocMatch
            ? [
                {
                  documentId: anyDocMatch[1],
                  pageNumber: 1,
                  verbatimQuote: "MASTER SERVICES AGREEMENT",
                },
              ]
            : [],
        };
      } else if (promptText.includes("NEXT LEGAL STEPS for the client")) {
        jsonOutput = {
          clientNextSteps: [
            {
              priority: "immediate",
              category: "notice_cure",
              title: "Send formal 10-day written cure notice to Meridian Supply Co.",
              whyItMatters: "Section 7.1 requires written notice and cure opportunity before termination.",
              dueDate: "2026-06-05",
              checklist: ["Send written cure notice via certified mail and email."],
            },
          ],
        };
      } else if (/CURRENT USER QUESTION:\n.*\bPDF\b/i.test(promptText)) {
        jsonOutput = {
          reply: "I made a letter you can send.",
          files: [
            {
              name: "Letter to my attorney",
              format: "pdf",
              content: "# Letter to my attorney\n\nThe agreement gives **15 days** to cure.\n\n- Effective date: [date]",
            },
          ],
        };
      } else if (promptText.includes("You are Steve")) {
        const docMatch = promptText.match(/\[DOC id="([^"]+)" name="([^"]+)" page=(\d+)\]/);
        jsonOutput = {
          reply: "Based on your case records, you have an active contract with a cure notice requirement.",
          citations: docMatch
            ? [
                {
                  documentId: docMatch[1],
                  pageNumber: Number(docMatch[3]),
                  verbatimQuote: "Agreement",
                },
              ]
            : [],
        };
      } else {
        const pdfDocMatch = promptText.match(/\[DOC id="([^"]+)" name="[^"]*\.pdf"/);
        const anyDocMatch = promptText.match(/\[DOC id="([^"]+)"/);
        const targetDocId = pdfDocMatch?.[1] || anyDocMatch?.[1] || "";
        const csvDocMatch = promptText.match(/\[DOC id="([^"]+)" name="[^"]*\.csv"/);
        const isPdfMatter = Boolean(pdfDocMatch);

        jsonOutput = {
          governingLaw: isPdfMatter ? "Washington" : "California",
          venueOrArbitration: null,
          curePeriodDays: isPdfMatter ? 10 : 15,
          liabilityCapCents: null,
          opposingParty: isPdfMatter ? "Meridian Supply Co." : "Redwood Retail Group Inc.",
          opposingAliases: [],
          opposingPartyConfidence: "high",
          opposingPartyRationale: isPdfMatter
            ? "Meridian Supply Co. is the counterparty identified in the matter records."
            : "Redwood Retail Group Inc. is the counterparty identified in the matter records.",
          opposingPartyEvidence: [],
          facts: [
            {
              category: "signature",
              elementKey: "formation",
              title: isPdfMatter
                ? "Executed Agreement Record (01_Apex_Agreement_Executed.pdf)"
                : "Executed SaaS Agreement Record",
              summary: isPdfMatter
                ? "Signed and executed by /s/ Amanda Todd on 2026-01-15."
                : "Executed and signed by /s/ Dana Lin on 2026-01-10.",
              eventDate: isPdfMatter ? "2026-01-15" : "2026-01-10",
              amountCents: null,
              documentId: targetDocId,
              pageNumber: 1,
              verbatimQuote: isPdfMatter
                ? "MASTER SERVICES AGREEMENT (EXECUTED COPY)"
                : "SAAS IMPLEMENTATION AGREEMENT",
            },
            {
              category: "contract_term",
              elementKey: "notice_and_cure",
              title: "Contractual Cure Window",
              summary: isPdfMatter
                ? "Requires 10 calendar days written notice to cure."
                : "Requires 15 calendar days written notice to cure.",
              eventDate: null,
              amountCents: null,
              documentId: targetDocId,
              pageNumber: isPdfMatter ? 2 : 1,
              verbatimQuote: isPdfMatter ? "7.1 Cure Window." : "8.1 Notice and Cure.",
            },
            ...(csvDocMatch
              ? [
                  {
                    category: "damages",
                    elementKey: "damages_and_caps",
                    title: "Invoice INV-201",
                    summary: "Milestone billing entry for $15,000.00.",
                    eventDate: "2026-02-01",
                    amountCents: 1500000,
                    documentId: csvDocMatch[1],
                    pageNumber: 1,
                    verbatimQuote: "2026-02-01,Invoice,INV-201",
                  },
                ]
              : []),
          ],
          elements: [
            {
              elementKey: "formation",
              label: "1. Contract Formation & Governing Terms",
              status: "supported",
              summary: "Executed agreement present in file.",
              supportingFactIndices: [0],
              missingDetails: [],
            },
            {
              elementKey: "notice_and_cure",
              label: "3. Notice & Cure Compliance",
              status: "partial_or_disputed",
              summary: "Cure window specified; written cure proof missing.",
              supportingFactIndices: [1],
              missingDetails: ["Proof of written cure notice not yet uploaded."],
            },
          ],
          contradictions: [
            {
              severity: "warning",
              title: "Contract Requires Written Cure Notice — Proof Missing",
              description:
                "Agreement requires written cure notice before termination, but no proof of notice was uploaded.",
              relatedFactIndices: [1],
            },
          ],
          questions: [
            {
              question: "Did you transmit written notice of default/cure prior to filing?",
              reason: "Satisfying cure-window notice preconditions.",
              relatedFactIndex: 1,
            },
          ],
          legalPlan: {
            executiveThesis:
              "Serve statutory cure demand immediately to satisfy contractual notice preconditions, then enforce unpaid invoice balance.",
            winningLeverage: [
              "Signed Master Services Agreement on record.",
              "Itemized invoice ledger confirms unpaid milestone amounts.",
            ],
            keyVulnerabilities: [
              "Confirm delivery proof of formal written cure notice.",
            ],
            steps: [
              {
                priority: "immediate",
                title: "Transmit Formal Written Cure Notice",
                rationale: "Contract requires written notice prior to termination or suit.",
                actionItems: [
                  "Send formal default & cure notice attaching ledger invoices.",
                  "Archive signed delivery confirmation.",
                ],
              },
              {
                priority: "litigation",
                title: "Prepare Complaint & Injunctive Relief Packet",
                rationale: "Escalate immediately if cure period expires without payment.",
                actionItems: ["Draft verified complaint citing executed agreement quotes."],
              },
            ],
          },
          clientNextSteps: [
            {
              priority: "immediate",
              category: "preserve_evidence",
              title: "Preserve executed agreement and invoice ledger originals",
              whyItMatters: "Protects chain of custody for billing and notice proof.",
              dueDate: null,
              checklist: ["Keep original PDFs and CSV billing exports unmodified."],
            },
            {
              priority: "this_week",
              category: "notice_cure",
              title: "Verify written cure notice delivery",
              whyItMatters: "Contractual cure window must be satisfied before filing.",
              dueDate: null,
              checklist: ["Confirm proof of written notice transmission."],
            },
          ],
        };
      }

      const payload = {
        id: "resp_e2e",
        object: "response",
        output_text: JSON.stringify(jsonOutput),
        output: [
          {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: JSON.stringify(jsonOutput) }],
          },
        ],
      };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(payload));
    });
  });

  await new Promise<void>((resolve) => {
    server!.listen(3101, "127.0.0.1", () => resolve());
  });

  return async () => {
    if (server) {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
  };
}
