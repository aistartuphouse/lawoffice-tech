import crypto from "node:crypto";
import { getDb } from "@/lib/domain/db";
import { sourceVersion } from "@/lib/domain/source-version";
import type { MatterWorkspace } from "@/lib/domain/types";
import type { CaseAudience } from "@/lib/client/case-overview";

/*
 * Things made from the whole case are kept until the case changes, so asking
 * again is instant. The version is worked out from what the reader may see, so
 * a copy is only ever reused for someone who would get the same one.
 */

export interface Artifact {
  bytes: Buffer;
  /** "reused" cost nothing. "stale" replaced one made before the case changed. */
  state: "reused" | "new" | "stale" | "missing";
  createdAt: string;
}

/** Raise when the layout or wording of a stored kind changes. */
const LAYOUT = 1;
/** After this, whoever was making it is taken to have stopped. */
const LEASE_MS = 5 * 60_000;

interface Row {
  source_version: string;
  status: string;
  content_base64: string | null;
  updated_at: string;
}

type Kind = "summary_pdf" | "summary_text" | "likelihood";

/** What is already kept for this version of the case, without making anything. */
export async function readArtifact(options: {
  ws: MatterWorkspace;
  kind: Kind;
  audience: CaseAudience;
  version?: string;
}): Promise<Buffer | null> {
  const { ws, kind, audience, version = sourceVersion(ws) } = options;
  const row = (await (await getDb()).get(
    "SELECT content_base64 FROM case_artifacts WHERE matter_id = ? AND kind = ? AND audience = ? AND status = 'ready' AND source_version = ?",
    ws.matter.id,
    kind,
    audience,
    `${LAYOUT}:${version}`
  )) as unknown as Pick<Row, "content_base64"> | undefined;
  return row?.content_base64 ? Buffer.from(row.content_base64, "base64") : null;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function caseArtifact(options: {
  ws: MatterWorkspace;
  kind: Kind;
  audience: CaseAudience;
  contentType: string;
  /** Null when what was made isn't good enough to keep. */
  make: () => Promise<{ bytes: Uint8Array; keep: boolean }>;
  waitMs?: number;
  /** When it rests on less than the whole case, a fingerprint of just that. */
  version?: string;
}): Promise<Artifact> {
  const { ws, kind, audience, contentType, make, waitMs = 60_000 } = options;
  const version = `${LAYOUT}:${options.version ?? sourceVersion(ws)}`;
  const key = [ws.matter.id, kind, audience];
  const db = await getDb();
  const read = async () =>
    (await db.get(
      "SELECT source_version, status, content_base64, updated_at FROM case_artifacts WHERE matter_id = ? AND kind = ? AND audience = ?",
      ...key
    )) as unknown as Row | undefined;
  const ready = (row?: Row) =>
    row && row.status === "ready" && row.source_version === version && row.content_base64
      ? { bytes: Buffer.from(row.content_base64, "base64"), createdAt: row.updated_at }
      : null;

  const first = await read();
  const kept = ready(first);
  if (kept) return { ...kept, state: "reused" };
  const state = !first
    ? ("new" as const)
    : first.status === "ready" && first.source_version === version
      ? ("missing" as const)
      : ("stale" as const);

  const jobId = crypto.randomUUID();
  const until = Date.now() + waitMs;
  let mine = false;
  for (;;) {
    const now = new Date();
    const claimed = await db.run(
      `INSERT INTO case_artifacts (matter_id, kind, audience, source_version, status, job_id, content_type, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'making', ?, ?, ?, ?)
       ON CONFLICT (matter_id, kind, audience) DO UPDATE SET
         source_version = excluded.source_version, status = 'making', job_id = excluded.job_id,
         content_type = excluded.content_type, content_base64 = NULL, updated_at = excluded.updated_at
       WHERE case_artifacts.status <> 'making' OR case_artifacts.updated_at < ?`,
      ...key,
      version,
      jobId,
      contentType,
      now.toISOString(),
      now.toISOString(),
      new Date(now.getTime() - LEASE_MS).toISOString()
    );
    if (Number(claimed.changes) > 0) {
      mine = true;
      break;
    }
    // Someone else is making it: wait for theirs instead of doing it twice.
    if (Date.now() >= until) break;
    await pause(200);
    const theirs = ready(await read());
    if (theirs) return { ...theirs, state: "reused" };
  }

  try {
    const made = await make();
    const bytes = Buffer.from(made.bytes);
    const createdAt = new Date().toISOString();
    if (mine) {
      await db.run(
        made.keep
          ? "UPDATE case_artifacts SET status = 'ready', content_base64 = ?, updated_at = ? WHERE matter_id = ? AND kind = ? AND audience = ? AND job_id = ?"
          : "UPDATE case_artifacts SET status = 'failed', content_base64 = ?, updated_at = ? WHERE matter_id = ? AND kind = ? AND audience = ? AND job_id = ?",
        made.keep ? bytes.toString("base64") : null,
        createdAt,
        ...key,
        jobId
      );
    }
    return { bytes, state, createdAt };
  } catch (err) {
    if (mine) {
      await db.run(
        "UPDATE case_artifacts SET status = 'failed', updated_at = ? WHERE matter_id = ? AND kind = ? AND audience = ? AND job_id = ?",
        new Date().toISOString(),
        ...key,
        jobId
      );
    }
    throw err;
  }
}
