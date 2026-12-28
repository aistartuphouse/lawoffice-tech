// Gives an existing administrator super administrator access. Run on the server
// by someone who already controls the database:
//   node scripts/grant-super-admin.mjs admin@example.com --yes
// Uses DATABASE_URL when set, otherwise the local SQLite file.
import crypto from "node:crypto";
import path from "node:path";

const [email, flag] = process.argv.slice(2);
if (!email || flag !== "--yes") {
  console.error("Usage: node scripts/grant-super-admin.mjs <admin email> --yes");
  process.exit(1);
}
const address = email.trim().toLowerCase();
const now = new Date().toISOString();
const detail = `Super administrator access was granted to ${address} from the server command line.`;
const url = process.env.DATABASE_URL?.trim();

let find, grant, log, close;
if (url) {
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  find = async () => (await client.query("SELECT id, role, is_active FROM users WHERE email = $1", [address])).rows[0];
  grant = (id) => client.query("UPDATE users SET is_super_admin = 1 WHERE id = $1", [id]);
  log = (id) =>
    client.query(
      `INSERT INTO security_audit_logs (id, event_type, detail, created_at, target_user_id, previous_value, new_value, result)
       VALUES ($1, 'SUPER_ADMIN_GRANTED', $2, $3, $4, 'false', 'true', 'success')`,
      [crypto.randomUUID(), detail, now, id]
    );
  close = () => client.end();
} else {
  const { DatabaseSync } = await import("node:sqlite");
  const file =
    process.env.JA_DB_PATH || path.join(process.env.DATA_DIR || "./data", "justice-amplified.db");
  const db = new DatabaseSync(file);
  find = async () => db.prepare("SELECT id, role, is_active FROM users WHERE email = ?").get(address);
  grant = async (id) => db.prepare("UPDATE users SET is_super_admin = 1 WHERE id = ?").run(id);
  log = async (id) =>
    db
      .prepare(
        `INSERT INTO security_audit_logs (id, event_type, detail, created_at, target_user_id, previous_value, new_value, result)
         VALUES (?, 'SUPER_ADMIN_GRANTED', ?, ?, ?, 'false', 'true', 'success')`
      )
      .run(crypto.randomUUID(), detail, now, id);
  close = async () => db.close();
}

const user = await find();
if (!user || user.role !== "admin" || Number(user.is_active) !== 1) {
  console.error(`${address} is not an active administrator. Nothing was changed.`);
  await close();
  process.exit(1);
}
await grant(user.id);
await log(user.id);
await close();
console.log(`${address} is now a super administrator. The change is in the security audit log.`);
