/**
 * Syncs real Plaid Sandbox Transactions, using the credentials in .env.local. Skipped when
 * they're absent, and never runs against Production.
 */
import path from "node:path";
import { PlaidError } from "plaid";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { accessTokenSecret, completeLink, removeConnection, startLink, startUpdateLink, type Deps } from "../connections";
import { openDb, type Db } from "../db";
import { connections, transactions } from "../db/schema";
import { eq } from "drizzle-orm";
import { getPlaid, plaidEnv } from "../plaid/client";
import type { SecretStore } from "../secret-store";
import { recentTransactions, syncConnection } from "./index";
import { listHoldings } from "./investments";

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

describe.runIf(enabled)("Plaid Sandbox sync", () => {
  let db: Db;
  let close: () => Promise<void>;
  let deps: Deps;
  beforeAll(async () => {
    ({ db, close } = await openDb());
    deps = { db, plaid: getPlaid(), secrets: new MemorySecrets(), env: "sandbox" };
  });
  afterAll(() => close());

  test("syncs a new Connection's history without duplicates", { timeout: 150_000 }, async () => {
    const linkToken = await startLink(deps, "bank");
    let publicToken: string;
    try {
      ({ public_token: publicToken } = await deps.plaid.sandbox.createPublicToken({
        institution_id: "ins_109508",
        initial_products: ["transactions"],
      }));
    } catch (e) {
      if (e instanceof PlaidError) throw new Error(`Plaid ${e.statusCode}`);
      throw e;
    }
    const { connectionId } = await completeLink(deps, { linkToken, publicToken, institutionId: "ins_109508" });
    try {
      // Plaid builds a new Item's history in the background; poll as a fresh team must. Sandbox
      // can report HISTORICAL_UPDATE_COMPLETE before delivering anything, so also wait for data.
      let status = "";
      let total = 0;
      for (let i = 0; i < 25 && (status !== "HISTORICAL_UPDATE_COMPLETE" || total === 0); i++) {
        const r = await syncConnection(deps, connectionId);
        if (!r.ok) throw new Error(r.error);
        status = r.historyStatus;
        total += r.added;
        if (status !== "HISTORICAL_UPDATE_COMPLETE" || total === 0) await new Promise((res) => setTimeout(res, 3000));
      }
      expect(status).toBe("HISTORICAL_UPDATE_COMPLETE");

      // Sandbox may still trickle in Transactions after that status, so don't assert "nothing
      // new". Assert what matters: Syncing again never duplicates a Transaction.
      const before = await db.select({ id: transactions.id }).from(transactions);
      expect(before.length).toBeGreaterThan(0);
      const again = await syncConnection(deps, connectionId);
      if (!again.ok) throw new Error(again.error);
      const after = await db.select({ id: transactions.id }).from(transactions);
      expect(after.length).toBe(before.length + again.added);
      expect(new Set(after.map((t) => t.id)).size).toBe(after.length);

      const recent = await recentTransactions(db, connectionId, 3);
      expect(recent[0].name).toBeTruthy();
    } finally {
      await removeConnection(deps, connectionId);
    }
  });

  test("a Connection whose login expires is flagged, notifies, and can start Re-authentication", { timeout: 60_000 }, async () => {
    const sent: string[] = [];
    const d: Deps = { ...deps, notifier: { notify: async (title) => void sent.push(title) } };
    const linkToken = await startLink(d, "bank");
    const { public_token } = await d.plaid.sandbox.createPublicToken({ institution_id: "ins_109508", initial_products: ["transactions"] });
    const { connectionId } = await completeLink(d, { linkToken, publicToken: public_token, institutionId: "ins_109508" });
    try {
      const accessToken = (await d.secrets.get(accessTokenSecret(connectionId)))!;
      await d.plaid.sandbox.resetItemLogin({ access_token: accessToken });

      const r = await syncConnection(d, connectionId);
      expect(r).toMatchObject({ ok: false, code: "ITEM_LOGIN_REQUIRED" });
      const [row] = await db.select().from(connections).where(eq(connections.id, connectionId));
      expect(row.health).toBe("login_required");
      expect(sent).toEqual(["First Platypus Bank needs you to log in again"]);

      // Update mode needs a browser to finish, but the link token proves Plaid accepts it.
      expect(await startUpdateLink(d, connectionId)).toMatch(/^link-sandbox-/);
    } finally {
      await removeConnection(d, connectionId);
    }
  });

  test("syncs an investment Connection's Holdings and Securities", { timeout: 120_000 }, async () => {
    const linkToken = await startLink(deps, "investment");
    let publicToken: string;
    try {
      ({ public_token: publicToken } = await deps.plaid.sandbox.createPublicToken({
        institution_id: "ins_109508",
        initial_products: ["investments"],
      }));
    } catch (e) {
      if (e instanceof PlaidError) throw new Error(`Plaid ${e.statusCode}`);
      throw e;
    }
    const { connectionId } = await completeLink(deps, { linkToken, publicToken, institutionId: "ins_109508" });
    try {
      let result = await syncConnection(deps, connectionId);
      for (let i = 0; i < 20 && result.ok && result.investments?.status === "preparing"; i++) {
        await new Promise((res) => setTimeout(res, 3000));
        result = await syncConnection(deps, connectionId);
      }
      if (!result.ok) throw new Error(result.error);
      expect(result.investments).toMatchObject({ status: "ok" });

      const list = await listHoldings(db, connectionId);
      expect(list.length).toBeGreaterThan(0);
      expect(list.some((h) => h.security.type)).toBe(true);
    } finally {
      await removeConnection(deps, connectionId);
    }
  });
});
