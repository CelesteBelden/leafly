import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { PlaidError } from "plaid";
import { eq } from "drizzle-orm";
import { openDb, type Db } from "../db";
import { accounts, connections, notifications, plaidPayloads, transactions } from "../db/schema";
import { accessTokenSecret, completeUpdateLink, startUpdateLink, type Deps } from "../connections";
import type { Notifier } from "../notifier";
import type { Plaid } from "../plaid/client";
import type { SecretStore } from "../secret-store";
import { syncConnection } from "./index";

class MemorySecrets implements SecretStore {
  map = new Map<string, string>();
  async get(n: string) { return this.map.get(n); }
  async set(n: string, v: string) { this.map.set(n, v); }
  async delete(n: string) { this.map.delete(n); }
}
class FakeNotifier implements Notifier {
  sent: { title: string; body: string }[] = [];
  async notify(title: string, body: string) { this.sent.push({ title, body }); }
}
const plaidError = (code: string) => new PlaidError({ message: code, statusCode: 400, body: { error_code: code, error_message: `msg ${code}` } });
const okPage = { added: [], modified: [], removed: [], next_cursor: "c", has_more: false, transactions_update_status: "HISTORICAL_UPDATE_COMPLETE", accounts: [] };

/** A fake Plaid whose /transactions/sync follows a script of outcomes, one per call. */
function fakePlaid(script: (string | "ok")[]) {
  let i = 0;
  return {
    transactions: {
      sync: vi.fn(async () => {
        const next = script[Math.min(i++, script.length - 1)];
        if (next === "ok") return okPage;
        throw plaidError(next);
      }),
    },
    link: { createToken: vi.fn<(req: Record<string, unknown>) => Promise<{ link_token: string }>>(async () => ({ link_token: "link-sandbox-update" })) },
    item: { get: vi.fn(async () => ({ item: { consent_expiration_time: "2027-11-01T00:00:00Z" } })) },
  };
}

let db: Db;
let close: () => Promise<void>;
let secrets: MemorySecrets;
let notifier: FakeNotifier;
const CONN = "00000000-0000-4000-8000-0000000000cc";

beforeAll(async () => ({ db, close } = await openDb()));
afterAll(() => close());
beforeEach(async () => {
  for (const t of [notifications, plaidPayloads, transactions, accounts, connections]) await db.delete(t);
  secrets = new MemorySecrets();
  notifier = new FakeNotifier();
  await db.insert(connections).values({ id: CONN, plaidItemId: "item-h", institutionId: "ins_12", institutionName: "Fidelity", kind: "bank", plaidEnv: "sandbox" });
  await secrets.set(accessTokenSecret(CONN), "access-sandbox-h");
});
const depsWith = (plaid: object, now = new Date("2026-11-28T12:00:00Z")): Deps => ({ db, plaid: plaid as unknown as Plaid, secrets, env: "sandbox", notifier, now: () => now });
const conn = async () => (await db.select().from(connections).where(eq(connections.id, CONN)))[0];

describe("Re-authentication", () => {
  test("ITEM_LOGIN_REQUIRED flags the Connection and notifies once", async () => {
    const plaid = fakePlaid(["ITEM_LOGIN_REQUIRED"]);
    await syncConnection(depsWith(plaid), CONN);
    await syncConnection(depsWith(plaid), CONN);
    await syncConnection(depsWith(plaid), CONN);
    expect(await conn()).toMatchObject({ health: "login_required", lastErrorCode: "ITEM_LOGIN_REQUIRED" });
    expect(notifier.sent).toEqual([{ title: "Fidelity needs you to log in again", body: expect.stringContaining("Re-authenticate") }]);
    expect(await db.select().from(notifications)).toHaveLength(1);
  });

  test("update mode reuses the existing Connection, clears the flag, and records consent expiry", async () => {
    await syncConnection(depsWith(fakePlaid(["ITEM_LOGIN_REQUIRED"])), CONN);
    const plaid = fakePlaid(["ok"]);
    const linkToken = await startUpdateLink(depsWith(plaid), CONN);
    expect(plaid.link.createToken.mock.calls[0][0]).toMatchObject({ access_token: "access-sandbox-h" });
    expect(plaid.link.createToken.mock.calls[0][0]).not.toHaveProperty("products");

    const done = await completeUpdateLink(depsWith(plaid), linkToken);
    expect(done).toEqual({ connectionId: CONN, institutionName: "Fidelity" });
    expect(await conn()).toMatchObject({ health: "ok", lastError: null, consecutiveFailures: 0, consentExpiresAt: new Date("2027-11-01T00:00:00Z") });
    expect(await db.select().from(connections)).toHaveLength(1); // no new Connection
  });

  test("an update-mode token can't be used to add a Connection, and works only once", async () => {
    const plaid = fakePlaid(["ok"]);
    const linkToken = await startUpdateLink(depsWith(plaid), CONN);
    await completeUpdateLink(depsWith(plaid), linkToken);
    await expect(completeUpdateLink(depsWith(plaid), linkToken)).rejects.toThrow("expired");
  });

  test("needing Re-authentication again after a fix notifies again", async () => {
    await syncConnection(depsWith(fakePlaid(["ITEM_LOGIN_REQUIRED"])), CONN);
    await syncConnection(depsWith(fakePlaid(["ok"])), CONN);
    await syncConnection(depsWith(fakePlaid(["ITEM_LOGIN_REQUIRED"])), CONN);
    expect(notifier.sent).toHaveLength(2);
  });
});

describe("repeated failures", () => {
  test("notifies once, at the third failure in a row", async () => {
    const plaid = fakePlaid(["INTERNAL_SERVER_ERROR"]);
    for (let i = 0; i < 5; i++) await syncConnection(depsWith(plaid), CONN);
    expect(await conn()).toMatchObject({ health: "failing", consecutiveFailures: 5 });
    expect(notifier.sent).toEqual([{ title: "Fidelity keeps failing to sync", body: expect.stringContaining("INTERNAL_SERVER_ERROR") }]);
  });

  test("one or two failures don't notify, and a success resets the count", async () => {
    const plaid = fakePlaid(["INTERNAL_SERVER_ERROR", "INTERNAL_SERVER_ERROR", "ok", "INTERNAL_SERVER_ERROR", "INTERNAL_SERVER_ERROR"]);
    for (let i = 0; i < 5; i++) await syncConnection(depsWith(plaid), CONN);
    expect(notifier.sent).toHaveLength(0);
    expect((await conn()).consecutiveFailures).toBe(2);
  });

  test("routine successful Syncs never notify", async () => {
    for (let i = 0; i < 3; i++) await syncConnection(depsWith(fakePlaid(["ok"])), CONN);
    expect(notifier.sent).toHaveLength(0);
  });
});

describe("consent expiry", () => {
  test("warns once when consent expires within two weeks", async () => {
    await db.update(connections).set({ consentExpiresAt: new Date("2026-12-05T18:00:00Z") });
    const plaid = fakePlaid(["ok"]);
    await syncConnection(depsWith(plaid), CONN);
    await syncConnection(depsWith(plaid, new Date("2026-11-29T12:00:00Z")), CONN);
    expect(notifier.sent).toEqual([{ title: "Fidelity access expires December 5", body: expect.stringContaining("Re-authenticate") }]);
  });

  test("doesn't warn when consent is further off", async () => {
    await db.update(connections).set({ consentExpiresAt: new Date("2027-06-01T00:00:00Z") });
    await syncConnection(depsWith(fakePlaid(["ok"])), CONN);
    expect(notifier.sent).toHaveLength(0);
  });
});
