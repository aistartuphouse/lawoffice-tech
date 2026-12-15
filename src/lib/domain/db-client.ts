import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import type { PoolConfig } from "pg";

export type SqlValue = string | number | bigint | Uint8Array | null;
export type DbDialect = "sqlite" | "postgres";

export interface DbRunResult {
  changes: number;
}

export interface DbQueryExecutor {
  get<T = Record<string, unknown>>(
    sql: string,
    ...args: SqlValue[]
  ): Promise<T | undefined>;
  all<T = Record<string, unknown>>(
    sql: string,
    ...args: SqlValue[]
  ): Promise<T[]>;
  run(sql: string, ...args: SqlValue[]): Promise<DbRunResult>;
}

export interface DbClient extends DbQueryExecutor {
  dialect: DbDialect;
  exec(sql: string): Promise<void>;
  batch(statements: Array<{ sql: string; args?: SqlValue[] }>): Promise<void>;
  transaction<T>(fn: (tx: DbQueryExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  isRemote: boolean;
}

export function getDataDir(): string {
  if (process.env.DATA_DIR) {
    return path.resolve(process.env.DATA_DIR);
  }
  // On Vercel, process.cwd() (/var/task) is read-only; only os.tmpdir() is writable.
  if (process.env.VERCEL === "1") {
    return path.join(os.tmpdir(), "justice-amplified-data");
  }
  return path.resolve(process.cwd(), "data");
}

/**
 * Converts SQLite-style `?` parameter placeholders to PostgreSQL `$1, $2, ...`
 * while preserving `?` characters inside string literals, quoted identifiers,
 * dollar-quoted strings, and SQL comments.
 */
export function toPostgresPlaceholders(sql: string): string {
  let out = "";
  let paramIndex = 0;
  let i = 0;
  const len = sql.length;

  while (i < len) {
    const ch = sql[i];

    // Single-quoted string literal ('...' with '' escape)
    if (ch === "'") {
      let j = i + 1;
      while (j < len) {
        if (sql[j] === "'") {
          if (sql[j + 1] === "'") {
            j += 2;
            continue;
          }
          j++;
          break;
        }
        j++;
      }
      out += sql.slice(i, j);
      i = j;
      continue;
    }

    // Double-quoted identifier ("..." with "" escape)
    if (ch === '"') {
      let j = i + 1;
      while (j < len) {
        if (sql[j] === '"') {
          if (sql[j + 1] === '"') {
            j += 2;
            continue;
          }
          j++;
          break;
        }
        j++;
      }
      out += sql.slice(i, j);
      i = j;
      continue;
    }

    // Line comment (-- ...)
    if (ch === "-" && sql[i + 1] === "-") {
      const nl = sql.indexOf("\n", i + 2);
      const end = nl === -1 ? len : nl + 1;
      out += sql.slice(i, end);
      i = end;
      continue;
    }

    // Block comment (/* ... */)
    if (ch === "/" && sql[i + 1] === "*") {
      const close = sql.indexOf("*/", i + 2);
      const end = close === -1 ? len : close + 2;
      out += sql.slice(i, end);
      i = end;
      continue;
    }

    // Dollar-quoted string ($tag$...$tag$)
    if (ch === "$") {
      const rest = sql.slice(i);
      const tagMatch = rest.match(/^\$([a-zA-Z_][a-zA-Z0-9_]*)?\$/);
      if (tagMatch) {
        const tag = tagMatch[0];
        const close = sql.indexOf(tag, i + tag.length);
        const end = close === -1 ? len : close + tag.length;
        out += sql.slice(i, end);
        i = end;
        continue;
      }
    }

    if (ch === "?") {
      paramIndex += 1;
      out += `$${paramIndex}`;
      i += 1;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

function toPgArgs(args: SqlValue[]): unknown[] {
  return args.map((v) => {
    if (typeof v === "bigint") return v.toString();
    if (v instanceof Uint8Array && !Buffer.isBuffer(v)) return Buffer.from(v);
    return v;
  });
}

function toSqliteArgs(args: SqlValue[]): SQLInputValue[] {
  return args as SQLInputValue[];
}

export function resolvePostgresConnectionConfig(connectionString: string): {
  poolConfig: PoolConfig;
  isRemote: boolean;
} {
  let sanitizedUrl = connectionString;
  let hostname = "";
  let sslMode = "";

  try {
    const parsed = new URL(connectionString);
    hostname = parsed.hostname.toLowerCase();
    sslMode = (parsed.searchParams.get("sslmode") || "").toLowerCase();

    // Strip permissive sslmode params so pg doesn't override our explicit ssl object
    // with strict verify-full semantics against Supabase's pooler certificate chain.
    if (sslMode === "require" || sslMode === "prefer" || sslMode === "allow") {
      parsed.searchParams.delete("sslmode");
      sanitizedUrl = parsed.toString();
    }
  } catch {
    // Keep raw connectionString if URL parsing fails; pg will validate it.
  }

  const isLocalHost =
    hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
  const isRemote = hostname ? !isLocalHost : true;

  let ssl: PoolConfig["ssl"] = undefined;
  if (sslMode === "disable") {
    ssl = false;
  } else if (sslMode === "verify-full" || sslMode === "verify-ca") {
    ssl = { rejectUnauthorized: true };
  } else if (sslMode === "require" || sslMode === "prefer" || sslMode === "allow" || isRemote) {
    ssl = {
      rejectUnauthorized: process.env.PGSSL_REJECT_UNAUTHORIZED === "true",
    };
  }

  return {
    isRemote,
    poolConfig: {
      connectionString: sanitizedUrl,
      ssl,
      max: process.env.VERCEL === "1" ? 5 : 10,
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 10_000,
      allowExitOnIdle: true,
    },
  };
}

export interface PostgresPoolLike {
  query(
    sql: string,
    values?: unknown[]
  ): Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
  connect(): Promise<PostgresClientLike>;
  end(): Promise<void>;
}

export interface PostgresClientLike {
  query(
    sql: string,
    values?: unknown[]
  ): Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
  release(): void;
}

function makePgExecutor(
  runner: PostgresPoolLike | PostgresClientLike
): DbQueryExecutor {
  const runQuery = (sql: string, args: SqlValue[]) => {
    const converted = toPostgresPlaceholders(sql);
    return args.length > 0
      ? runner.query(converted, toPgArgs(args))
      : runner.query(converted);
  };

  return {
    async get<T = Record<string, unknown>>(
      sql: string,
      ...args: SqlValue[]
    ): Promise<T | undefined> {
      const res = await runQuery(sql, args);
      if (res.rows.length === 0) return undefined;
      return res.rows[0] as T;
    },
    async all<T = Record<string, unknown>>(
      sql: string,
      ...args: SqlValue[]
    ): Promise<T[]> {
      const res = await runQuery(sql, args);
      return res.rows as T[];
    },
    async run(sql: string, ...args: SqlValue[]): Promise<DbRunResult> {
      const res = await runQuery(sql, args);
      return { changes: Number(res.rowCount ?? 0) };
    },
  };
}

export async function createPostgresClient(
  connectionString: string,
  injectedPool?: { pool: PostgresPoolLike; isRemote?: boolean }
): Promise<DbClient> {
  let pool: PostgresPoolLike;
  let isRemote: boolean;

  if (injectedPool) {
    pool = injectedPool.pool;
    isRemote =
      injectedPool.isRemote ??
      resolvePostgresConnectionConfig(connectionString).isRemote;
  } else {
    // Dynamic import keeps pg out of local-only SQLite paths.
    const pgMod = await import("pg");
    const PoolCtor = pgMod.Pool ?? pgMod.default?.Pool;
    const resolved = resolvePostgresConnectionConfig(connectionString);
    pool = new PoolCtor(resolved.poolConfig) as unknown as PostgresPoolLike;
    isRemote = resolved.isRemote;
  }

  const executor = makePgExecutor(pool);

  return {
    dialect: "postgres",
    isRemote,
    ...executor,

    async exec(sql: string): Promise<void> {
      if (!sql.trim()) return;
      await pool.query(sql);
    },

    async batch(
      statements: Array<{ sql: string; args?: SqlValue[] }>
    ): Promise<void> {
      if (statements.length === 0) return;
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        for (const s of statements) {
          await client.query(
            toPostgresPlaceholders(s.sql),
            toPgArgs(s.args ?? [])
          );
        }
        await client.query("COMMIT");
      } catch (err) {
        try {
          await client.query("ROLLBACK");
        } catch {
          // ignore rollback error after original failure
        }
        throw err;
      } finally {
        client.release();
      }
    },

    async transaction<T>(fn: (tx: DbQueryExecutor) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      const txExecutor = makePgExecutor(client);
      try {
        await client.query("BEGIN");
        const result = await fn(txExecutor);
        await client.query("COMMIT");
        return result;
      } catch (err) {
        try {
          await client.query("ROLLBACK");
        } catch {
          // ignore rollback error after original failure
        }
        throw err;
      } finally {
        client.release();
      }
    },

    async close(): Promise<void> {
      await pool.end();
    },
  };
}

export async function createLocalSqliteClient(dbPath: string): Promise<DbClient> {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  // Dynamic import keeps node:sqlite out of remote-only runtime paths (e.g. Supabase on Vercel).
  const { DatabaseSync } = await import("node:sqlite");
  const db: DatabaseSync = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");

  // Serialize interactive transactions on the single local SQLite connection
  // so concurrent async callers never interleave BEGIN/COMMIT statements.
  let txQueue: Promise<void> = Promise.resolve();

  const localExecutor: DbQueryExecutor = {
    async get<T = Record<string, unknown>>(
      sql: string,
      ...args: SqlValue[]
    ): Promise<T | undefined> {
      return db.prepare(sql).get(...toSqliteArgs(args)) as T | undefined;
    },
    async all<T = Record<string, unknown>>(
      sql: string,
      ...args: SqlValue[]
    ): Promise<T[]> {
      return db.prepare(sql).all(...toSqliteArgs(args)) as T[];
    },
    async run(sql: string, ...args: SqlValue[]): Promise<DbRunResult> {
      const res = db.prepare(sql).run(...toSqliteArgs(args));
      return { changes: Number(res.changes || 0) };
    },
  };

  return {
    dialect: "sqlite",
    isRemote: false,
    ...localExecutor,

    async exec(sql: string): Promise<void> {
      db.exec(sql);
    },

    async batch(
      statements: Array<{ sql: string; args?: SqlValue[] }>
    ): Promise<void> {
      if (statements.length === 0) return;
      db.exec("BEGIN");
      try {
        for (const s of statements) {
          db.prepare(s.sql).run(...toSqliteArgs(s.args ?? []));
        }
        db.exec("COMMIT");
      } catch (err) {
        try {
          db.exec("ROLLBACK");
        } catch {
          // ignore rollback error
        }
        throw err;
      }
    },

    async transaction<T>(fn: (tx: DbQueryExecutor) => Promise<T>): Promise<T> {
      let release!: () => void;
      const prev = txQueue;
      txQueue = new Promise<void>((resolve) => {
        release = resolve;
      });
      await prev;
      db.exec("BEGIN");
      try {
        const result = await fn(localExecutor);
        db.exec("COMMIT");
        return result;
      } catch (err) {
        try {
          db.exec("ROLLBACK");
        } catch {
          // ignore rollback error
        }
        throw err;
      } finally {
        release();
      }
    },

    async close(): Promise<void> {
      db.close();
    },
  };
}
