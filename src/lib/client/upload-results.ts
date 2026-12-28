import type { UploadedDocument } from "@/lib/domain/types";

export type UploadFileState =
  | "waiting"
  | "sending"
  | "sent"
  /** The four below come only from the server's answer. */
  | "added"
  | "duplicate"
  | "unreadable"
  | "skipped";

export interface UploadBatch {
  files: Array<{ name: string; state: UploadFileState }>;
  phase: "sending" | "saving" | "done";
  /** New documents, to point out in the file index. */
  addedIds: string[];
}

export function startBatch(names: string[]): UploadBatch {
  return {
    phase: "sending",
    files: names.map((name) => ({ name, state: "sending" })),
    addedIds: [],
  };
}

/** Matches each chosen file to the record the server made for it. */
export function finishBatch(
  chosen: Array<{ name: string; relativePath: string }>,
  before: UploadedDocument[],
  after: UploadedDocument[]
): UploadBatch {
  const known = new Set(before.map((d) => d.id));
  const fresh = after.filter((d) => !known.has(d.id));
  const addedIds: string[] = [];
  const files = chosen.map(({ name, relativePath }) => {
    let at = fresh.findIndex((d) => d.relativePath === relativePath);
    if (at < 0) at = fresh.findIndex((d) => d.filename === name);
    if (at < 0) return { name, state: "skipped" as const };
    const [doc] = fresh.splice(at, 1);
    if (doc.ingestionStatus === "duplicate") return { name, state: "duplicate" as const };
    addedIds.push(doc.id);
    const unreadable =
      doc.ingestionStatus === "unsupported" || doc.ingestionStatus === "corrupt_unreadable";
    return { name, state: unreadable ? ("unreadable" as const) : ("added" as const) };
  });
  return { phase: "done", files, addedIds };
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);

/** One line for what really happened, for example "4 documents added to your case." */
export function batchSummary(batch: UploadBatch, caseName: string): string {
  const count = (state: UploadFileState) => batch.files.filter((f) => f.state === state).length;
  const added = batch.addedIds.length;
  const twice = count("duplicate");
  const lines: string[] = [];
  if (added === 1 && batch.files.length === 1) lines.push("Your document has been uploaded.");
  else if (added > 0) lines.push(`${plural(added, "1 document", "documents")} added to ${caseName}.`);
  if (twice > 0) {
    lines.push(
      batch.files.length === 1
        ? `This file is already on ${caseName}, so it is only counted once.`
        : `${plural(twice, "1 file was", "files were")} already there, so ${twice === 1 ? "it is" : "they are"} only counted once.`
    );
  }
  if (count("skipped") > 0 && added === 0 && twice === 0) lines.push("There was nothing to add.");
  return lines.join(" ");
}
