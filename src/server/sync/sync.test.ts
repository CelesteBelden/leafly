import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { PlaidError } from "plaid";
import { eq } from "drizzle-orm";
import { openDb, type Db } from "../db";
import { accounts, connections, netWorthSnapshots, notifications, plaidPayloads, transactions, unusualCharges } from "../db/schema";
import { dailyNetWorth } from "../net-worth";
import { accessTokenSecret, type Deps } from "../connections";
import type { Plaid } from "../plaid/client";
import type { SecretStore } from "../secret-store";
import { recentTransactions, syncAll, syncConnection, transactionCounts } from "./index";

class MemorySecrets implements SecretStore {
  map = new Map<string, string>();
  async get(n: string) { return this.map.get(n); }
  async set(n: string, v: string) { this.map.set(n, v); }
  async delete(n: string) { this.map.delete(n); }
}

const account = { account_id: "acc-1", name: "Plaid Checking", official_name: null, mask: "0000", type: "depository", subtype: "checking", balances: { current: 100, available: 90, iso_currency_code: "USD" } };

const tx = (id: string, over: Record<string, unknown> = {}) => ({
  transaction_id: id,
  account_id: "acc-1",
  amount: 12.5,
  iso_currency_code: "USD",
  date: "2026-11-20",
  authorized_date: "2026-11-19",
  datetime: null,
  name: `Merchant ${id}`,
  merchant_name: `Merchant ${id}`,
  pending: false,
  pending_transaction_id: null,
  personal_finance_category: { primary: "FOOD_AND_DRINK", detailed: "FOOD_AND_DRINK_COFFEE" },
  payment_channel: "in store",
  ...over,
});

type Page = { added?: object[]; modified?: object[]; removed?: object[]; next_cursor: string; has_more?: boolean; status?: string };
const page = (p: Page) => ({
  added: p.added ?? [],
  modified: p.modified ?? [],
  removed: p.removed ?? [],
  next_cursor: p.next_cursor,
  has_more: p.has_more ?? false,
  transactions_update_status: p.status ?? "HISTORICAL_UPDATE_COMPLETE",
  accounts: [account],
  request_id: "req",
});
const plaidError = (code: string) =>
  new PlaidError({ message: code, statusCode: 400, body: { error_code: code, error_message: `msg ${code}` } });

/** A fake /transactions/sync that serves scripted pages, keyed by the cursor it's called with. */
function fakePlaid(script: Record<string, ReturnType<typeof page> | Error>) {
  const sync = vi.fn(async (req: { cursor?: string }) => {
    const r = script[req.cursor ?? ""];
    if (!r) throw new Error(`no scripted page for cursor ${req.cursor}`);
    if (r instanceof Error) throw r;
    return r;
  });
  return { transactions: { sync } };
}

let db: Db;
let close: () => Promise<void>;
let secrets: MemorySecrets;
const CONN = "00000000-0000-4000-8000-000000000001";

beforeAll(async () => ({ db, close } = await openDb()));
afterAll(() => close());
beforeEach(async () => {
  await db.delete(netWorthSnapshots);
  await db.delete(unusualCharges);
  await db.delete(notifications);
  await db.delete(plaidPayloads);
  await db.delete(transactions);
  await db.delete(accounts);
  await db.delete(connections);
  secrets = new MemorySecrets();
  await db.insert(connections).values({ id: CONN, plaidItemId: "item-1", institutionId: "ins_1", institutionName: "First Platypus Bank", kind: "bank", plaidEnv: "sandbox" });
  await secrets.set(accessTokenSecret(CONN), "access-sandbox-1");
});

const depsWith = (plaid: object): Deps => ({ db, plaid: plaid as unknown as Plaid, secrets, env: "sandbox" });
const visible = async () => (await recentTransactions(db, CONN, 100)).map((t) => t.id).sort();
const cursor = async () => (await db.select().from(connections).where(eq(connections.id, CONN)))[0].transactionsCursor;

describe("syncConnection", () => {
  test("pulls every page, stores Transactions, Accounts, payloads and the cursor", async () => {
    const plaid = fakePlaid({
      "": page({ added: [tx("t1"), tx("p1", { pending: true })], next_cursor: "c1", has_more: true }),
      c1: page({ added: [tx("t2", { amount: -2500 })], next_cursor: "c2" }),
    });
    const r = await syncConnection(depsWith(plaid), CONN);
    expect(r).toMatchObject({ ok: true, added: 3, modified: 0, removed: 0, historyStatus: "HISTORICAL_UPDATE_COMPLETE" });
    expect(await visible()).toEqual(["p1", "t1", "t2"]);
    expect(await cursor()).toBe("c2");
    expect((await db.select().from(plaidPayloads)).length).toBe(2);
    const [t2] = await db.select().from(transactions).where(eq(transactions.id, "t2"));
    // Sync re-applies Categories, so a new Transaction starts with Plaid's category.
    expect(t2).toMatchObject({ amount: "-2500.0000", plaidCategoryPrimary: "FOOD_AND_DRINK", category: "Food and drink", pending: false, date: "2026-11-20" });
    expect((await db.select().from(accounts))[0].currentBalance).toBe("100.0000");
  });

  test("a Pending transaction that posts becomes a Removed transaction, kept but hidden", async () => {
    const plaid = fakePlaid({
      "": page({ added: [tx("p1", { pending: true, amount: 20 })], next_cursor: "c1" }),
      c1: page({ added: [tx("t1", { pending_transaction_id: "p1", amount: 21.5 })], removed: [{ transaction_id: "p1", account_id: "acc-1" }], next_cursor: "c2" }),
    });
    await syncConnection(depsWith(plaid), CONN);
    await syncConnection(depsWith(plaid), CONN);
    expect(await visible()).toEqual(["t1"]);
    const [p1] = await db.select().from(transactions).where(eq(transactions.id, "p1"));
    expect(p1.removedAt).toBeInstanceOf(Date);
    const [t1] = await db.select().from(transactions).where(eq(transactions.id, "t1"));
    expect(t1).toMatchObject({ pendingTransactionId: "p1", amount: "21.5000", pending: false });
  });

  test("modified Transactions are updated in place, keeping when they were first seen", async () => {
    const plaid = fakePlaid({
      "": page({ added: [tx("t1", { amount: 10 })], next_cursor: "c1" }),
      c1: page({ modified: [tx("t1", { amount: 11, merchant_name: "Corrected" })], next_cursor: "c2" }),
    });
    await syncConnection(depsWith(plaid), CONN);
    const [before] = await db.select().from(transactions);
    await syncConnection(depsWith(plaid), CONN);
    const rows = await db.select().from(transactions);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ amount: "11.0000", merchantName: "Corrected" });
    expect(rows[0].firstSeenAt).toEqual(before.firstSeenAt);
  });

  test("re-applying the same pages creates no duplicates", async () => {
    const pages = { "": page({ added: [tx("t1"), tx("t2")], next_cursor: "c1" }) };
    await syncConnection(depsWith(fakePlaid(pages)), CONN);
    await db.update(connections).set({ transactionsCursor: null }); // as if the cursor had been lost
    await syncConnection(depsWith(fakePlaid(pages)), CONN);
    expect(await db.select().from(transactions)).toHaveLength(2);
  });

  test("restarts from the original cursor when data changes mid-pagination", async () => {
    let calls = 0;
    const plaid = {
      transactions: {
        sync: vi.fn(async (req: { cursor?: string }) => {
          calls++;
          if (!req.cursor) return page({ added: [tx("t1")], next_cursor: "c1", has_more: true });
          if (calls === 2) throw plaidError("TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION");
          return page({ added: [tx("t2")], next_cursor: "c2" });
        }),
      },
    };
    const r = await syncConnection(depsWith(plaid), CONN);
    expect(r).toMatchObject({ ok: true, added: 2 });
    expect(plaid.transactions.sync.mock.calls.map((c) => c[0].cursor)).toEqual([undefined, "c1", undefined, "c1"]);
    expect(await visible()).toEqual(["t1", "t2"]);
  });

  test("a failure part-way through changes nothing, not even the cursor", async () => {
    const plaid = fakePlaid({
      "": page({ added: [tx("t1")], next_cursor: "c1", has_more: true }),
      c1: plaidError("INTERNAL_SERVER_ERROR"),
    });
    const r = await syncConnection(depsWith(plaid), CONN);
    expect(r).toMatchObject({ ok: false, code: "INTERNAL_SERVER_ERROR" });
    expect(await db.select().from(transactions)).toHaveLength(0);
    expect(await cursor()).toBeNull();
  });

  test("a Connection without the Transactions product syncs as empty, not as an error", async () => {
    const r = await syncConnection(depsWith(fakePlaid({ "": plaidError("PRODUCTS_NOT_SUPPORTED") })), CONN);
    expect(r).toMatchObject({ ok: true, added: 0, historyStatus: "NO_TRANSACTIONS" });
  });

  test("a Connection that needs Re-authentication is reported with Plaid's code", async () => {
    const r = await syncConnection(depsWith(fakePlaid({ "": plaidError("ITEM_LOGIN_REQUIRED") })), CONN);
    expect(r).toMatchObject({ ok: false, code: "ITEM_LOGIN_REQUIRED" });
  });
});

describe("syncAll", () => {
  test("syncs only active Connections in the current environment", async () => {
    const other = "00000000-0000-4000-8000-000000000002";
    const removed = "00000000-0000-4000-8000-000000000003";
    await db.insert(connections).values([
      { id: other, plaidItemId: "item-2", institutionId: "ins_2", institutionName: "Real Bank", kind: "bank", plaidEnv: "production" },
      { id: removed, plaidItemId: "item-3", institutionId: "ins_3", institutionName: "Old Bank", kind: "bank", plaidEnv: "sandbox", removedAt: new Date() },
    ]);
    const plaid = fakePlaid({ "": page({ added: [tx("t1")], next_cursor: "c1" }) });
    const results = await syncAll(depsWith(plaid));
    expect(results.map((r) => r.institutionName)).toEqual(["First Platypus Bank"]);
    expect(await transactionCounts(db)).toEqual(new Map([[CONN, 1]]));
    // A Net worth snapshot of the synced Balances (checking $100), for this environment only.
    expect(await dailyNetWorth(db, "sandbox")).toMatchObject([{ cash: 100, netWorth: 100 }]);
    expect(await dailyNetWorth(db, "production")).toEqual([]);
  });

  test("concurrent Syncs run one after another, never interleaved", async () => {
    const order: string[] = [];
    const plaid = {
      transactions: {
        sync: vi.fn(async (req: { cursor?: string }) => {
          order.push(`start ${req.cursor ?? "-"}`);
          await new Promise((r) => setTimeout(r, 20));
          order.push(`end ${req.cursor ?? "-"}`);
          return page({ added: [], next_cursor: req.cursor ? "c2" : "c1" });
        }),
      },
    };
    await Promise.all([syncAll(depsWith(plaid)), syncAll(depsWith(plaid))]);
    expect(order).toEqual(["start -", "end -", "start c1", "end c1"]);
  });
});
