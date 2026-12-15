import { spawn } from "node:child_process";
import path from "node:path";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, seedDemoEnvironment } from "./seed-demo.mjs";

const dataDir = path.resolve("./data-demo");
const dbPath = path.resolve("./data-demo/demo.db");

await seedDemoEnvironment({ dataDir, dbPath });

console.log("\n=== Local Demo Server Ready (Isolated SQLite + Local Disk) ===");
console.log(`Database : ${dbPath}`);
console.log(`Password : ${DEMO_PASSWORD}`);
for (const acc of DEMO_ACCOUNTS) {
  console.log(`  [${acc.role.toUpperCase()}] ${acc.email} (${acc.fullName})`);
}
console.log("Open http://localhost:3000/login once Next.js starts.\n");

const nextBin = path.resolve("./node_modules/next/dist/bin/next");
const child = spawn(process.execPath, [nextBin, "dev"], {
  stdio: "inherit",
  env: {
    ...process.env,
    DATA_DIR: dataDir,
    JA_DB_PATH: dbPath,
  },
});

child.on("exit", (code) => {
  process.exit(code ?? 0);
});
