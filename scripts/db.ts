/**
 * Local development PostgreSQL (real PostgreSQL 17 binaries via embedded-postgres).
 * Data persists in ./.pgdata. Production should use a managed PostgreSQL instance instead.
 *
 *   npm run db:start   # keeps running until Ctrl+C
 */
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import path from "node:path";

const dataDir = path.resolve(process.cwd(), ".pgdata");
const port = Number(process.env.PGPORT_LOCAL ?? 5433);

async function main() {
  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: "bbit",
    password: process.env.PG_LOCAL_PASSWORD ?? "bbit_local_dev",
    port,
    persistent: true,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
  });

  if (!existsSync(path.join(dataDir, "PG_VERSION"))) {
    console.log("Initialising new database cluster in", dataDir);
    await pg.initialise();
  }
  await pg.start();
  try {
    await pg.createDatabase("bbit_erp");
  } catch {
    /* already exists */
  }
  console.log(`PostgreSQL running on localhost:${port} (database bbit_erp). Ctrl+C to stop.`);

  const stop = async () => {
    await pg.stop();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  setInterval(() => {}, 1 << 30);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
