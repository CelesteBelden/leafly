import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { openDb, type Db } from "./db";
import { accounts, connections, transactions } from "./db/schema";
import {
  categoryLabel,
  listTransactions,
  PAGE_SIZE,
  parseFilters,
  transactionFilterOptions,
  type TransactionFilters,
} from "./transactions";

let db: Db;
let close: () => Promise<void>;
const SANDBOX = "00000000-0000-4000-8000-000000000001";
const PROD = "00000000-0000-4000-8000-000000000002";

beforeAll(async () => ({ db, close } = await openDb()));
afterAll(() => close());
beforeEach(async () => {
  await db.delete(transactions);
  await db.delete(accounts);
  await db.delete(connections);
  await db.insert(connections).values([
    { id: SANDBOX, plaidItemId: "item-1", institutionId: "ins_1", institutionName: "First Platypus Bank", kind: "bank", plaidEnv: "sandbox" },
    { id: PROD, plaidItemId: "item-2", institutionId: "ins_2", institutionName: "Real Bank", kind: "bank", plaidEnv: "production" },
  ]);
  await db.insert(accounts).values([
    { id: "chk", connectionId: SANDBOX, name: "Checking", mask: "0000", type: "depository" },
    { id: "card", connectionId: SANDBOX, name: "Credit Card", mask: "3333", type: "credit" },
    { id: "real", connectionId: PROD, name: "Real Checking", type: "depository" },
  ]);
});

type Tx = typeof transactions.$inferInsert;
const tx = (id: string, over: Partial<Tx> = {}): Tx => ({
  id,
  connectionId: SANDBOX,
  accountId: "chk",
  amount: "10",
  date: "2026-11-01",
  name: `Name ${id}`,
  merchantName: `Merchant ${id}`,
  pending: false,
  plaidCategoryPrimary: "FOOD_AND_DRINK",
  ...over,
});
const all: TransactionFilters = { showRemoved: false, page: 1 };
const ids = async (f: Partial<TransactionFilters> = {}) =>
  (await listTransactions(db, "sandbox", { ...all, ...f })).rows.map((r) => r.id);

test("newest first, Pending marked, Removed hidden unless asked, other environment never shown", async () => {
  await db.insert(transactions).values([
    tx("old", { date: "2026-10-01" }),
    tx("new", { date: "2026-11-20", pending: true }),
    tx("gone", { date: "2026-11-25", removedAt: new Date() }),
    tx("prod", { connectionId: PROD, accountId: "real", date: "2026-11-27" }),
  ]);
  const { rows } = await listTransactions(db, "sandbox", all);
  expect(rows.map((r) => [r.id, r.pending])).toEqual([["new", true], ["old", false]]);
  expect(rows[0]).toMatchObject({ accountName: "Checking", institutionName: "First Platypus Bank" });
  expect(await ids({ showRemoved: true })).toEqual(["gone", "new", "old"]);
});

test("filters by Account, Category and date range, and searches merchant or description", async () => {
  await db.insert(transactions).values([
    tx("a", { date: "2026-11-01", merchantName: "Blue Bottle Coffee" }),
    tx("b", { date: "2026-11-10", accountId: "card", plaidCategoryPrimary: "TRAVEL", merchantName: null, name: "UNITED AIRLINES 0123" }),
    tx("c", { date: "2026-11-20", merchantName: "50% Off Store", name: "SHOP" }),
  ]);
  expect(await ids({ accountId: "card" })).toEqual(["b"]);
  expect(await ids({ category: "FOOD_AND_DRINK" })).toEqual(["c", "a"]);
  expect(await ids({ from: "2026-11-05", to: "2026-11-10" })).toEqual(["b"]);
  expect(await ids({ q: "coffee" })).toEqual(["a"]);
  expect(await ids({ q: "united" })).toEqual(["b"]);
  // LIKE wildcards are literal: "%" matches only text containing a percent sign.
  expect(await ids({ q: "%" })).toEqual(["c"]);
  expect(await ids({ q: "_" })).toEqual([]);
});

test("pages through 24 months of history quickly", async () => {
  const rows: Tx[] = [];
  const start = Date.parse("2024-11-28");
  for (let i = 0; i < 6000; i++) {
    const date = new Date(start + (i % 730) * 86_400_000).toISOString().slice(0, 10);
    rows.push(tx(`t${i}`, { date, accountId: i % 2 ? "chk" : "card" }));
  }
  for (let i = 0; i < rows.length; i += 1000) await db.insert(transactions).values(rows.slice(i, i + 1000));

  const t0 = performance.now();
  const first = await listTransactions(db, "sandbox", all);
  const searched = await listTransactions(db, "sandbox", { ...all, q: "Merchant t59", page: 1 });
  const elapsed = performance.now() - t0;

  expect(first.rows).toHaveLength(PAGE_SIZE);
  expect(first.hasMore).toBe(true);
  expect(first.rows[0].date).toBe("2026-11-27");
  expect(searched.rows.length).toBeGreaterThan(0);
  const last = await listTransactions(db, "sandbox", { ...all, page: 60 });
  expect(last.rows).toHaveLength(PAGE_SIZE);
  expect(last.hasMore).toBe(false);
  expect(elapsed).toBeLessThan(1000);
});

test("filter options list this environment's Accounts and Categories", async () => {
  await db.insert(transactions).values([
    tx("a"),
    tx("b", { plaidCategoryPrimary: "TRAVEL" }),
    tx("p", { connectionId: PROD, accountId: "real", plaidCategoryPrimary: "RENT_AND_UTILITIES" }),
  ]);
  const o = await transactionFilterOptions(db, "sandbox");
  expect(o.accounts.map((a) => a.id)).toEqual(["chk", "card"]);
  expect(o.categories).toEqual(["FOOD_AND_DRINK", "TRAVEL"]);
});

test("parseFilters drops malformed values", () => {
  expect(parseFilters({ account: " chk ", from: "2026-13-45", to: "2026-11-01", q: ["coffee", "x"], removed: "1", page: "-2" })).toEqual({
    accountId: "chk",
    category: undefined,
    from: undefined,
    to: "2026-11-01",
    q: "coffee",
    showRemoved: true,
    page: 1,
  });
  expect(parseFilters({ page: "3", from: "2026-02-30" })).toMatchObject({ page: 3, from: undefined });
});

test("categoryLabel", () => {
  expect(categoryLabel("FOOD_AND_DRINK")).toBe("Food and drink");
  expect(categoryLabel(null)).toBe("Uncategorized");
});
