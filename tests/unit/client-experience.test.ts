import { describe, expect, it } from "vitest";
import { sanitizeUserPreferences } from "@/lib/auth/preferences";
import { pinnedFirst } from "@/lib/client/dashboard-summary";
import { batchSummary, finishBatch, startBatch } from "@/lib/client/upload-results";
import type { MatterQueueItem, UploadedDocument } from "@/lib/domain/types";

describe("the client dashboard's cases", () => {
  it("puts pinned cases first and keeps the order of the rest", () => {
    const queue = ["a", "b", "c", "d"].map((id) => ({ matter: { id } }) as unknown as MatterQueueItem);
    const cases = pinnedFirst(queue, ["d", "gone", "b"]);
    expect(cases.map((c) => c.matter.id)).toEqual(["d", "b", "a", "c"]);
  });
});

describe("what an upload says happened", () => {
  const doc = (id: string, filename: string, ingestionStatus = "parsed_ok", relativePath = filename) =>
    ({ id, filename, relativePath, ingestionStatus }) as unknown as UploadedDocument;
  const file = (name: string, relativePath = name) => ({ name, relativePath });

  it("promises nothing while files are still being sent", () => {
    const batch = startBatch(["a.pdf"]);
    expect(batch.files).toEqual([{ name: "a.pdf", state: "sending" }]);
    expect(batchSummary(batch, "your case")).toBe("");
  });

  it("reports each file from the server's own records", () => {
    const before = [doc("1", "old.pdf")];
    const after = [
      ...before,
      doc("2", "letter.pdf"),
      doc("3", "copy.pdf", "duplicate"),
      doc("4", "broken.pdf", "corrupt_unreadable"),
    ];
    const batch = finishBatch(
      ["letter.pdf", "copy.pdf", "broken.pdf", "lost.pdf"].map((n) => file(n)),
      before,
      after
    );
    expect(batch.files.map((f) => f.state)).toEqual(["added", "duplicate", "unreadable", "skipped"]);
    expect(batch.addedIds).toEqual(["2", "4"]);
    expect(batchSummary(batch, "your case")).toBe(
      "2 documents added to your case. 1 file was already there, so it is only counted once."
    );
  });

  it("tells two files with one name apart by their folder", () => {
    const batch = finishBatch(
      [file("scan.pdf", "march/scan.pdf"), file("scan.pdf", "april/scan.pdf")],
      [],
      [doc("april", "scan.pdf", "duplicate", "april/scan.pdf"), doc("march", "scan.pdf", "parsed_ok", "march/scan.pdf")]
    );
    expect(batch.files.map((f) => f.state)).toEqual(["added", "duplicate"]);
    expect(batch.addedIds).toEqual(["march"]);
  });

  it("does not call a file already on the case new", () => {
    const old = [doc("1", "letter.pdf")];
    const batch = finishBatch([file("letter.pdf")], old, old);
    expect(batch.files[0].state).toBe("skipped");
    expect(batchSummary(batch, "your case")).toBe("There was nothing to add.");
  });
});

describe("appearance choices", () => {
  it("keeps the ones that exist and drops the rest", () => {
    expect(
      sanitizeUserPreferences({
        theme: "light",
        steveQuiet: true,
        pinnedCases: ["m-1", "m-1", "<script>", 7],
        caseColors: { "m-1": "teal", "m-2": "gold", "bad id": "blue" },
      })
    ).toMatchObject({ theme: "light", steveQuiet: true, pinnedCases: ["m-1"], caseColors: { "m-1": "teal" } });
    const odd = sanitizeUserPreferences({ theme: "neon", steveQuiet: "yes", caseColors: { "m-2": "gold" } });
    expect(odd.theme).toBeUndefined();
    expect(odd.steveQuiet).toBeUndefined();
    expect(odd.caseColors ?? {}).toEqual({});
  });
});
