import { PDFDocument } from "pdf-lib";
import {
  buildCaseSummary,
  buildKeyFacts,
  currentDocuments,
  describeDocument,
  documentKindLabel,
  explainStrength,
} from "@/lib/client/case-story";
import { type CaseAudience } from "@/lib/client/case-overview";
import type { MatterWorkspace } from "@/lib/domain/types";
import { embedFonts, FlowWriter, MUTED } from "./pdf-layout";

/** The case summary as a document people can read, print and keep. */
export async function buildSummaryPdf(
  ws: MatterWorkspace,
  audience: CaseAudience,
  now = new Date()
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fonts = await embedFonts(doc);
  doc.setTitle(`${ws.matter.title} - Case Summary`);
  doc.setProducer("lawoffice.tech");
  doc.setCreator("lawoffice.tech");
  doc.setCreationDate(now);
  const w = new FlowWriter(doc, fonts);
  w.newPage();
  w.text(ws.matter.title, { font: fonts.sansBold, size: 20, after: 4 });
  w.text(
    `Case Summary | ${ws.matter.docketNumber ? `Docket ${ws.matter.docketNumber} | ` : ""}${now.toLocaleDateString("en-US", { dateStyle: "long" })}`,
    { font: fonts.sans, size: 10, color: MUTED, after: 14 }
  );
  for (const s of buildCaseSummary(ws, audience)) {
    w.heading(s.heading, 2);
    s.lines.forEach((l) => w.text(l, { after: 6 }));
  }

  const strength = explainStrength(ws);
  if (strength) {
    w.heading("Case strength", 2);
    w.text(
      `${strength.label}. ${strength.supported} of ${strength.total} parts of the case are backed by documents. This counts evidence and does not predict a result.`
    );
    strength.needs.slice(0, 5).forEach((n) => w.bullet(`Still needed: ${n}`));
  }

  const facts = buildKeyFacts(ws, audience);
  if (facts.length) {
    w.heading("Key facts and sources", 2);
    for (const f of facts) {
      w.text(`${f.number}. ${f.text}`, { after: 1 });
      w.text(
        f.anchor ? `Source: ${f.anchor.documentName}, page ${f.anchor.pageNumber}` : f.basis ?? "",
        { font: fonts.sans, size: 9, color: MUTED, indent: 16, after: 6 }
      );
    }
  }

  const files = currentDocuments(ws);
  if (files.length) {
    w.heading("Files", 2);
    for (const d of files) {
      w.text(`${d.filename} (${documentKindLabel(d)})`, { font: fonts.bodyBold, after: 1 });
      w.text(describeDocument(ws, d, audience), { size: 10, indent: 16, after: 6 });
    }
  }

  const pages = doc.getPages();
  pages.forEach((page, i) =>
    page.drawText(`Page ${i + 1} of ${pages.length}`, {
      x: 64,
      y: 36,
      size: 9,
      font: fonts.sans,
      color: MUTED,
    })
  );
  return doc.save();
}
