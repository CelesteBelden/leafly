import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";
import { dataDir } from "../paths";

/**
 * The database interface the rest of the app depends on. It's a plain Drizzle Postgres
 * database, so Neon can replace PGlite later without touching callers (docs/adr/0004).
 */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const migrationsFolder = path.join(process.cwd(), "drizzle");

/** Opens a PGlite database (in memory when `dir` is omitted) and applies all migrations. */
export async function openDb(dir?: string): Promise<{ db: Db; close: () => Promise<void> }> {
  const client = new PGlite(dir);
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder });
  return { db, close: () => client.close() };
}

// PGlite allows only one open handle per data directory, so keep a single instance per
// server process, surviving Next.js hot reloads.
const g = globalThis as typeof globalThis & { __leaflyDb?: Promise<Db> };

/** The app's database, stored in data/db. */
export function getDb(): Promise<Db> {
  g.__leaflyDb ??= openDb(path.join(dataDir(), "db")).then(({ db }) => db);
  return g.__leaflyDb;
}
