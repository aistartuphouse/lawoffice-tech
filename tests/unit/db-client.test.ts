import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BaseExternalAccountClient, GoogleAuth } from "google-auth-library";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const connectorMocks = vi.hoisted(() => {
  const getOptions = vi.fn();
  const close = vi.fn();
  const connectorInitArgs: Array<unknown> = [];
  const poolInitArgs: Array<unknown> = [];
  const poolEnd = vi.fn(async () => undefined);
  const poolQuery = vi.fn(async () => ({ rows: [{ ok: 1 }], rowCount: 1 }));
  return {
    getOptions,
    close,
    connectorInitArgs,
    poolInitArgs,
    poolEnd,
    poolQuery,
  };
});

vi.mock("@vercel/oidc", () => ({
  getVercelOidcToken: vi.fn(async () => "mock.vercel.oidc.jwt"),
}));

vi.mock("@google-cloud/cloud-sql-connector", () => {
  class MockConnector {
    constructor(opts?: unknown) {
      connectorMocks.connectorInitArgs.push(opts);
    }
    getOptions = connectorMocks.getOptions;
    close = connectorMocks.close;
  }
  return {
    Connector: MockConnector,
    IpAddressTypes: {
      PUBLIC: "PUBLIC",
      PRIVATE: "PRIVATE",
      PSC: "PSC",
    },
    AuthTypes: {
      PASSWORD: "PASSWORD",
      IAM: "IAM",
    },
  };
});

vi.mock("pg", () => {
  class MockPool {
    constructor(config: unknown) {
      connectorMocks.poolInitArgs.push(config);
    }
    query = connectorMocks.poolQuery;
    connect = vi.fn();
    end = connectorMocks.poolEnd;
  }
  return { Pool: MockPool, default: { Pool: MockPool } };
});
import {
  claimCleanContinuation,
  claimStallRecovery,
  clearMatterAnalysisJob,
  createMatter,
  getDataDir,
  getDb,
  getEffectiveMatterAnalysisStatus,
  getMatter,
  getMatterWorkspace,
  grantMatterAccess,
  insertDocumentWithPages,
  listMatterAccessUsers,
  replaceMatterAnalysis,
  resetDbConnectionForTests,
  touchMatterAnalysisJob,
  upsertMatterAnalysisJob,
} from "@/lib/domain/db";
import {
  createPostgresClient,
  resolveCloudSqlConnectorAuth,
  resolveCloudSqlPoolParameters,
  resolvePostgresConnectionConfig,
  toPostgresPlaceholders,
  type PostgresClientLike,
  type PostgresPoolLike,
} from "@/lib/domain/db-client";
import { createUserAccount, authenticateCredentials } from "@/lib/auth/auth";

describe("Database Adapter (Supabase Postgres & Local SQLite Fallback)", () => {
  let tmpDir: string;
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ja-db-"));
    connectorMocks.getOptions.mockReset();
    connectorMocks.close.mockReset();
    connectorMocks.poolEnd.mockClear();
    connectorMocks.poolQuery.mockClear();
    connectorMocks.connectorInitArgs.length = 0;
    connectorMocks.poolInitArgs.length = 0;
    for (const k of [
      "DATA_DIR",
      "JA_DB_PATH",
      "DATABASE_URL",
      "SUPABASE_DB_URL",
      "POSTGRES_URL",
      "POSTGRES_PRISMA_URL",
      "POSTGRES_URL_NON_POOLING",
      "PGSSL_REJECT_UNAUTHORIZED",
      "CLOUD_SQL_CONNECTION_NAME",
      "CLOUD_SQL_IP_TYPE",
      "CLOUD_SQL_AUTH_TYPE",
      "CLOUD_SQL_USER",
      "CLOUD_SQL_PASSWORD",
      "CLOUD_SQL_DATABASE",
      "PGUSER",
      "PGPASSWORD",
      "PGDATABASE",
      "GCS_PROJECT_ID",
      "GCP_PROJECT_ID",
      "GCS_CLIENT_EMAIL",
      "GCP_SERVICE_ACCOUNT_EMAIL",
      "GCS_PRIVATE_KEY",
      "GCS_SERVICE_ACCOUNT_JSON",
      "GCS_WORKLOAD_IDENTITY_AUDIENCE",
      "GCP_PROJECT_NUMBER",
      "GCS_PROJECT_NUMBER",
      "GCP_WORKLOAD_IDENTITY_POOL_ID",
      "GCS_WORKLOAD_IDENTITY_POOL_ID",
      "GCP_WORKLOAD_IDENTITY_PROVIDER_ID",
      "GCS_WORKLOAD_IDENTITY_PROVIDER_ID",
      "GCS_OIDC_AUDIENCE",
      "GOOGLE_APPLICATION_CREDENTIALS",
      "VERCEL",
    ]) {
      savedEnv[k] = process.env[k];
      delete process.env[k];
    }
    await resetDbConnectionForTests();
  });

  afterEach(async () => {
    await resetDbConnectionForTests();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {
      // Ignore transient Windows file-handle lock from native SQLite teardown
    }
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it("uses os.tmpdir() instead of process.cwd()/data when VERCEL=1 and DATA_DIR is unset", () => {
    process.env.VERCEL = "1";
    const resolved = getDataDir();
    expect(resolved).toBe(path.join(os.tmpdir(), "justice-amplified-data"));
    expect(resolved).not.toBe(path.resolve(process.cwd(), "data"));
  });

  it("converts ? placeholders to $1, $2 while ignoring literals, identifiers, and comments", () => {
    const sql = `
      -- leading comment with ?
      SELECT "col?" FROM t
      WHERE a = ?
        AND b = 'what? it''s still ?'
        AND c = $tag$dollar ? literal$tag$
        /* block ? comment */
        AND d = ?
    `;
    const converted = toPostgresPlaceholders(sql);
    expect(converted).toContain("WHERE a = $1");
    expect(converted).toContain("AND b = 'what? it''s still ?'");
    expect(converted).toContain(`SELECT "col?" FROM t`);
    expect(converted).toContain("AND c = $tag$dollar ? literal$tag$");
    expect(converted).toContain("/* block ? comment */");
    expect(converted).toContain("AND d = $2");
  });

  it("resolves SSL and remote flags cleanly for Supabase Postgres URLs", () => {
    const supa = resolvePostgresConnectionConfig(
      "postgres://postgres.proj:secret@aws-2-us-east-1.pooler.supabase.com:6543/postgres?sslmode=require&supa=base-pooler.x"
    );
    expect(supa.isRemote).toBe(true);
    expect(supa.poolConfig.connectionString).not.toContain("sslmode=require");
    expect(supa.poolConfig.connectionString).toContain("supa=base-pooler.x");
    expect(supa.poolConfig.ssl).toEqual({ rejectUnauthorized: false });

    const local = resolvePostgresConnectionConfig(
      "postgresql://postgres:postgres@localhost:5432/justice_amplified"
    );
    expect(local.isRemote).toBe(false);
    expect(local.poolConfig.ssl).toBeUndefined();

    const strict = resolvePostgresConnectionConfig(
      "postgresql://postgres:secret@db.proj.supabase.co:5432/postgres?sslmode=verify-full"
    );
    expect(strict.isRemote).toBe(true);
    expect(strict.poolConfig.ssl).toEqual({ rejectUnauthorized: true });
  });

  it("executes get, all, run, batch, and transaction rollback via the Postgres DbClient adapter", async () => {
    const queries: Array<{ sql: string; values?: unknown[] }> = [];
    let released = 0;
    let ended = 0;

    const fakeClient: PostgresClientLike = {
      async query(sql, values) {
        queries.push({ sql, values });
        if (sql.includes("FAIL_ME")) {
          throw new Error("Simulated PG failure");
        }
        return { rows: [{ ok: 1 }], rowCount: 1 };
      },
      release() {
        released += 1;
      },
    };

    const fakePool: PostgresPoolLike = {
      async query(sql, values) {
        queries.push({ sql, values });
        if (sql.includes("SELECT * FROM users WHERE id = $1")) {
          return { rows: [{ id: "u1", email: "a@example.com" }], rowCount: 1 };
        }
        return { rows: [], rowCount: 2 };
      },
      async connect() {
        return fakeClient;
      },
      async end() {
        ended += 1;
      },
    };

    const pgDb = await createPostgresClient(
      "postgresql://postgres:pass@aws-0-us-west-1.pooler.supabase.com:6543/postgres",
      { pool: fakePool }
    );

    expect(pgDb.dialect).toBe("postgres");
    expect(pgDb.isRemote).toBe(true);

    const user = await pgDb.get<{ id: string }>(
      "SELECT * FROM users WHERE id = ?",
      "u1"
    );
    expect(user?.id).toBe("u1");

    const runRes = await pgDb.run(
      "UPDATE auth_rate_limits SET reset_at = ? WHERE key = ?",
      BigInt(1790000000000),
      "login:127.0.0.1"
    );
    expect(runRes.changes).toBe(2);
    expect(queries[1]).toEqual({
      sql: "UPDATE auth_rate_limits SET reset_at = $1 WHERE key = $2",
      values: ["1790000000000", "login:127.0.0.1"],
    });

    await pgDb.batch([
      { sql: "DELETE FROM facts WHERE matter_id = ?", args: ["m1"] },
      { sql: "DELETE FROM matters WHERE id = ?", args: ["m1"] },
    ]);
    expect(queries.some((q) => q.sql === "BEGIN")).toBe(true);
    expect(queries.some((q) => q.sql === "COMMIT")).toBe(true);

    await expect(
      pgDb.transaction(async (tx) => {
        await tx.run("INSERT INTO FAIL_ME VALUES (?)", "x");
      })
    ).rejects.toThrow("Simulated PG failure");
    expect(queries.some((q) => q.sql === "ROLLBACK")).toBe(true);
    expect(released).toBe(2);

    await pgDb.close();
    expect(ended).toBe(1);
  });

  it("keeps JA_DB_PATH isolated on local SQLite even when DATABASE_URL is set, and supports matter_access upsert", async () => {
    const dbFile = path.join(tmpDir, "isolated.db");
    process.env.DATA_DIR = tmpDir;
    process.env.JA_DB_PATH = dbFile;
    process.env.DATABASE_URL =
      "postgresql://postgres:secret@aws-0-us-west-1.pooler.supabase.com:6543/postgres";

    const db = await getDb();
    expect(db.dialect).toBe("sqlite");
    expect(db.isRemote).toBe(false);

    const user = await createUserAccount({
      email: "local.user@example.com",
      fullName: "Local User",
      password: "Password123!",
      role: "client",
    });
    const login = await authenticateCredentials(
      "local.user@example.com",
      "Password123!"
    );
    expect(login.ok).toBe(true);

    const now = new Date().toISOString();
    await createMatter({
      id: "m-local-1",
      title: "Local Fallback Matter",
      clientName: "Local User",
      clientEmail: user.email,
      opposingParty: "Vendor Co",
      opposingAliases: ["Vendor"],
      jurisdiction: "California",
      disputeType: "Contract",
      clientSummary: "Testing local SQLite adapter.",
      stage: "triage",
      urgency: "normal",
      conflictStatus: "clear",
      engagementAcknowledged: true,
      extractionProvider: "deterministic",
      ownerUserId: user.id,
      isSample: false,
      createdAt: now,
      updatedAt: now,
    });

    await grantMatterAccess("m-local-1", user.id, "viewer");
    await grantMatterAccess("m-local-1", user.id, "attorney");
    const accessUsers = await listMatterAccessUsers("m-local-1");
    expect(accessUsers).toHaveLength(1);
    expect(accessUsers[0].accessRole).toBe("attorney");

    await insertDocumentWithPages(
      {
        id: "doc-local-1",
        matterId: "m-local-1",
        filename: "contract.txt",
        mimeType: "text/plain",
        sizeBytes: 42,
        sha256: "a".repeat(64),
        docKind: "contract",
        ingestionStatus: "parsed_ok",
        pageCount: 1,
        storagePath: path.join(tmpDir, "contract.txt"),
        uploadedAt: now,
      },
      [
        {
          id: "pg-local-1",
          documentId: "doc-local-1",
          pageNumber: 1,
          textContent: "Contract signed on 2026-01-01.",
          readabilityStatus: "parsed_ok",
        },
      ]
    );

    await replaceMatterAnalysis(
      "m-local-1",
      [
        {
          id: "fact-local-1",
          matterId: "m-local-1",
          category: "signature",
          title: "Signed Contract",
          summary: "Signed Jan 1, 2026.",
          sourceType: "primary_document",
          verificationStatus: "verified_quote",
          createdAt: now,
        },
      ],
      [],
      [],
      []
    );

    const matter = await getMatter("m-local-1");
    expect(matter?.title).toBe("Local Fallback Matter");

    const ws = await getMatterWorkspace("m-local-1");
    expect(ws?.documents).toHaveLength(1);
    expect(ws?.facts).toHaveLength(1);
    expect(ws?.pagesByDocument["doc-local-1"]).toHaveLength(1);
  });

  it("persists analysis_jobs in DB for cross-instance status and ignores stale jobs", async () => {
    const dbFile = path.join(tmpDir, "jobs.db");
    process.env.DATA_DIR = tmpDir;
    process.env.JA_DB_PATH = dbFile;

    const now = new Date().toISOString();
    await createMatter({
      id: "m-job-1",
      title: "Job Status Matter",
      clientName: "Client",
      clientEmail: "c@example.com",
      opposingParty: "Opposing",
      opposingAliases: [],
      jurisdiction: "California",
      disputeType: "Contract",
      clientSummary: "Summary",
      stage: "triage",
      urgency: "normal",
      conflictStatus: "clear",
      engagementAcknowledged: true,
      extractionProvider: "deterministic",
      isSample: false,
      createdAt: now,
      updatedAt: now,
    });

    await upsertMatterAnalysisJob("m-job-1", {
      running: true,
      phase: "Scanning documents (1/3 done)",
      startedAt: now,
      queuedRuns: 1,
      needsContinuation: true,
    });

    const effective = await getEffectiveMatterAnalysisStatus("m-job-1");
    expect(effective).toEqual({
      running: true,
      phase: "Scanning documents (1/3 done)",
      startedAt: now,
      queuedRuns: 1,
      needsContinuation: true,
    });

    const ws = await getMatterWorkspace("m-job-1");
    expect(ws?.analysisJob?.phase).toBe("Scanning documents (1/3 done)");
    expect(ws?.analysisJob?.needsContinuation).toBe(true);

    // Simulate a crashed container whose job wasn't updated for > 90 seconds
    const staleAt = new Date(Date.now() - 2 * 60 * 1000).toISOString();
    const db = await getDb();
    await db.run(
      "UPDATE analysis_jobs SET updated_at = ?, needs_continuation = 0 WHERE matter_id = ?",
      staleAt,
      "m-job-1"
    );
    const stalled = await getEffectiveMatterAnalysisStatus("m-job-1");
    expect(stalled).toMatchObject({
      running: true,
      needsContinuation: true,
      stalled: true,
      stallRetries: 0,
    });

    // Heartbeat refreshes updated_at so an active long-running job stays non-stalled
    await touchMatterAnalysisJob("m-job-1");
    expect((await getEffectiveMatterAnalysisStatus("m-job-1"))?.stalled).toBeUndefined();

    // Clean continuation claim succeeds once and rejects duplicate concurrent claims
    await upsertMatterAnalysisJob("m-job-1", {
      running: true,
      phase: "Continuing...",
      startedAt: now,
      queuedRuns: 0,
      needsContinuation: true,
    });
    expect(await claimCleanContinuation("m-job-1")).toBe(true);
    expect(await claimCleanContinuation("m-job-1")).toBe(false);

    // Insert a pending document and verify capped stall recovery + zero-progress abort
    await insertDocumentWithPages(
      {
        id: "doc-pending-1",
        matterId: "m-job-1",
        filename: "slow.pdf",
        mimeType: "application/pdf",
        sizeBytes: 100,
        sha256: "c".repeat(64),
        docKind: "contract",
        ingestionStatus: "pending_ai_scan",
        pageCount: 0,
        storagePath: path.join(tmpDir, "slow.pdf"),
        uploadedAt: now,
      },
      []
    );

    await db.run(
      "UPDATE analysis_jobs SET updated_at = ? WHERE matter_id = ?",
      staleAt,
      "m-job-1"
    );
    const firstClaim = await claimStallRecovery("m-job-1");
    expect(firstClaim).toEqual({ action: "resume", pendingCount: 1, stallRetries: 1 });
    // Immediate second claim while updated_at is fresh is skipped
    expect(await claimStallRecovery("m-job-1")).toEqual({ action: "skip" });

    // If it stalls again with the same 1 pending doc (zero progress), abort instead of burning API calls
    await db.run(
      "UPDATE analysis_jobs SET updated_at = ? WHERE matter_id = ?",
      staleAt,
      "m-job-1"
    );
    expect(await claimStallRecovery("m-job-1")).toEqual({ action: "abort_stalled" });
    expect(await getEffectiveMatterAnalysisStatus("m-job-1")).toBeUndefined();

    await clearMatterAnalysisJob("m-job-1");
    expect(await getEffectiveMatterAnalysisStatus("m-job-1")).toBeUndefined();
  });

  it("resolves Cloud SQL Connector pool parameters from DATABASE_URL (including encoded backslash) and overrides", () => {
    const parsed = resolveCloudSqlPoolParameters({
      instanceConnectionName: "my-proj:us-central1:pg-main",
      connectionString:
        "postgresql://dbadmin:pass%40word%5C@34.1.2.3:5432/justice_db?sslmode=require",
    });
    expect(parsed).toEqual({
      instanceConnectionName: "my-proj:us-central1:pg-main",
      user: "dbadmin",
      password: "pass@word\\",
      database: "justice_db",
      ipType: "PUBLIC",
      authType: "PASSWORD",
    });

    process.env.CLOUD_SQL_USER = "iam-svc@my-proj.iam";
    process.env.CLOUD_SQL_DATABASE = "override_db";
    process.env.CLOUD_SQL_IP_TYPE = "private";
    process.env.CLOUD_SQL_AUTH_TYPE = "iam";
    const iamParams = resolveCloudSqlPoolParameters({
      instanceConnectionName: "my-proj:us-central1:pg-main",
    });
    expect(iamParams).toEqual({
      instanceConnectionName: "my-proj:us-central1:pg-main",
      user: "iam-svc@my-proj.iam",
      database: "override_db",
      ipType: "PRIVATE",
      authType: "IAM",
    });

    delete process.env.CLOUD_SQL_AUTH_TYPE;
    delete process.env.CLOUD_SQL_IP_TYPE;
    expect(() =>
      resolveCloudSqlPoolParameters({
        instanceConnectionName: "my-proj:us-central1:pg-main",
      })
    ).toThrow(/password is required/i);

    process.env.CLOUD_SQL_IP_TYPE = "INVALID";
    expect(() =>
      resolveCloudSqlPoolParameters({
        instanceConnectionName: "my-proj:us-central1:pg-main",
        user: "u",
        password: "p",
      })
    ).toThrow(/Invalid CLOUD_SQL_IP_TYPE/i);
  });

  it("reuses GCP Workload Identity Federation (Vercel OIDC) and static SA credentials for Cloud SQL Connector auth", async () => {
    process.env.VERCEL = "1";
    await expect(resolveCloudSqlConnectorAuth()).rejects.toThrow(
      /Google Cloud SQL Connector credentials are not configured on Vercel/i
    );

    process.env.GCS_CLIENT_EMAIL =
      "cloudsql-sa@justiceamplified.iam.gserviceaccount.com";
    process.env.GCS_PROJECT_NUMBER = "271443362257";
    process.env.GCP_WORKLOAD_IDENTITY_POOL_ID = "vercel-pool";
    process.env.GCP_WORKLOAD_IDENTITY_PROVIDER_ID = "vercel-pool";

    const wifAuth = await resolveCloudSqlConnectorAuth();
    expect(wifAuth).toBeInstanceOf(BaseExternalAccountClient);

    delete process.env.GCS_PROJECT_NUMBER;
    delete process.env.GCP_WORKLOAD_IDENTITY_POOL_ID;
    delete process.env.GCP_WORKLOAD_IDENTITY_PROVIDER_ID;
    process.env.GCS_PRIVATE_KEY = "-----BEGIN PRIVATE KEY-----\\nabc";
    const staticAuth = await resolveCloudSqlConnectorAuth();
    expect(staticAuth).toBeInstanceOf(GoogleAuth);
  });

  it("creates a pg Pool using Cloud SQL Connector mTLS stream and closes connector on db.close() or init error", async () => {
    process.env.VERCEL = "1";
    process.env.GCS_CLIENT_EMAIL =
      "cloudsql-sa@justiceamplified.iam.gserviceaccount.com";
    process.env.GCS_PROJECT_NUMBER = "271443362257";
    process.env.GCP_WORKLOAD_IDENTITY_POOL_ID = "vercel-pool";
    process.env.GCP_WORKLOAD_IDENTITY_PROVIDER_ID = "vercel-pool";

    const fakeStream = () => ({}) as never;
    connectorMocks.getOptions.mockResolvedValueOnce({ stream: fakeStream });

    const client = await createPostgresClient({
      instanceConnectionName: "justiceamplified:us-central1:main-pg",
      connectionString: "postgresql://postgres:secret%5C@ignored:5432/appdb",
    });

    expect(client.dialect).toBe("postgres");
    expect(client.isRemote).toBe(true);
    expect(connectorMocks.connectorInitArgs).toHaveLength(1);
    expect(
      (connectorMocks.connectorInitArgs[0] as { auth?: unknown }).auth
    ).toBeInstanceOf(BaseExternalAccountClient);
    expect(connectorMocks.getOptions).toHaveBeenCalledWith({
      instanceConnectionName: "justiceamplified:us-central1:main-pg",
      ipType: "PUBLIC",
      authType: "PASSWORD",
    });
    expect(connectorMocks.poolInitArgs[0]).toMatchObject({
      stream: fakeStream,
      user: "postgres",
      password: "secret\\",
      database: "appdb",
      max: 5,
    });
    expect(
      (connectorMocks.poolInitArgs[0] as Record<string, unknown>).ssl
    ).toBeUndefined();

    await client.get("SELECT 1");
    expect(connectorMocks.poolQuery).toHaveBeenCalledTimes(1);

    await client.close();
    expect(connectorMocks.poolEnd).toHaveBeenCalledTimes(1);
    expect(connectorMocks.close).toHaveBeenCalledTimes(1);

    connectorMocks.getOptions.mockRejectedValueOnce(new Error("IAM denied"));
    await expect(
      createPostgresClient({
        instanceConnectionName: "justiceamplified:us-central1:main-pg",
        user: "postgres",
        password: "secret",
      })
    ).rejects.toThrow("IAM denied");
    expect(connectorMocks.close).toHaveBeenCalledTimes(2);
  });
});
