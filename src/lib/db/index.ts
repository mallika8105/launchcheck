import pg from "pg";
import { readFile } from "node:fs/promises";
import path from "node:path";

// BIGINT -> number (ids and counts here stay far below 2^53)
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number.parseInt(v, 10));

const globalForPg = globalThis as unknown as { lcPool?: pg.Pool; lcMigrated?: Promise<void> };

/** One pool per process; survives Next.js dev hot reloads. */
export const pool =
  globalForPg.lcPool ??
  (globalForPg.lcPool = new pg.Pool({
    connectionString: process.env.DATABASE_URL ?? "postgres://launchcheck:launchcheck@localhost:5443/launchcheck",
    max: 10,
  }));

export async function migrate(): Promise<void> {
  const sql = await readFile(path.join(process.cwd(), "src/lib/db/schema.sql"), "utf8");
  await pool.query(sql);
}

/** Runs the migration once per process, the first time any caller needs the DB. */
export function ensureSchema(): Promise<void> {
  return (globalForPg.lcMigrated ??= migrate());
}
