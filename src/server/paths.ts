import path from "node:path";

/**
 * Root of the owner's personal data (database, secrets, IPS). Gitignored: see docs/adr/0007.
 * Override with LEAFLY_DATA_DIR, for example in tests.
 */
export function dataDir(): string {
  return process.env.LEAFLY_DATA_DIR ?? path.join(process.cwd(), "data");
}
