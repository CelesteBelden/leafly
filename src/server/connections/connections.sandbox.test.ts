/**
 * Runs the real Connection flow against Plaid's Sandbox, using the credentials in .env.local.
 * Skipped when they're absent, and never runs against Production: each Production
 * Connection permanently uses one of the Trial plan's 10.
 */
import path from "node:path";
import { PlaidError } from "plaid";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { openDb, type Db } from "../db";
import { connections } from "../db/schema";
import { getPlaid, plaidEnv } from "../plaid/client";
import type { SecretStore } from "../secret-store";
import { completeLink, listConnections, removeConnection, startLink, type Deps } from "./index";

try {
  process.loadEnvFile(path.join(process.cwd(), ".env.local"));
} catch {
  // No .env.local: the suite is skipped below.
}
const enabled = Boolean(process.env.PLAID_CLIENT_ID && process.env.PLAID_SECRET) && plaidEnv() === "sandbox";

class MemorySecrets implements SecretStore {
  map = new Map<string, string>();
  async get(n: string) { return this.map.get(n); }
  async set(n: string, v: string) { this.map.set(n, v); }
  async delete(n: string) { this.map.delete(n); }
}

/** Re-throws Plaid errors as plain messages, so no request details reach the test output. */
async function sanitized<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof PlaidError) {
      const body = (e.body ?? {}) as { error_code?: string; error_message?: string };
      throw new Error(`Plaid ${e.statusCode}: ${body.error_code} ${body.error_message}`);
    }
    throw e;
  }
}

describe.runIf(enabled)("Plaid Sandbox", () => {
  let db: Db;
  let close: () => Promise<void>;
  let deps: Deps;
  beforeAll(async () => {
    ({ db, close } = await openDb());
    deps = { db, plaid: getPlaid(), secrets: new MemorySecrets() };
  });
  afterAll(() => close());

  test("links First Platypus Bank, lists its Accounts, then removes it", { timeout: 60_000 }, async () => {
    const linkToken = await startLink(deps, "bank");
    expect(linkToken).toMatch(/^link-sandbox-/);

    // Stands in for the owner completing Plaid Link in the browser.
    const { public_token } = await sanitized(() =>
      deps.plaid.sandbox.createPublicToken({ institution_id: "ins_109508", initial_products: ["transactions"] }),
    );
    const result = await completeLink(deps, { linkToken, publicToken: public_token, institutionId: "ins_109508" });
    expect(result.accountsError).toBeUndefined();

    const [conn] = await listConnections(db);
    expect(conn.institutionName).toBe("First Platypus Bank");
    expect(conn.accounts.length).toBeGreaterThan(0);
    expect(conn.accounts.find((a) => a.subtype === "checking")?.mask).toMatch(/^\d{2,4}$/);

    await removeConnection(deps, conn.id);
    expect(await listConnections(db)).toHaveLength(0);
    expect((await db.select().from(connections))[0].removedAt).not.toBeNull();
  });
});
