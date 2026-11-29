import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import {
  addRule,
  applyCategories,
  CategoryError,
  categoryLabel,
  changeCategory,
  loadRules,
  PLAID_CATEGORIES,
} from "./categories";
import { openDb, type Db } from "./db";
import { accounts, connections, transactions } from "./db/schema";

let db: Db;
let close: () => Promise<void>;
let file: string;
const CONN = "00000000-0000-4000-8000-000000000001";

beforeAll(async () => ({ db, close } = await openDb()));
afterAll(() => close());
beforeEach(async () => {
  file = path.join(await mkdtemp(path.join(os.tmpdir(), "leafly-rules-")), "categorization-rules.json");
  await db.delete(transactions);
  await db.delete(accounts);
  await db.delete(connections);
  await db.insert(connections).values({ id: CONN, plaidItemId: "item-1", institutionId: "ins_1", institutionName: "First Platypus Bank", kind: "bank" });
  await db.insert(accounts).values({ id: "chk", connectionId: CONN, name: "Checking", type: "depository" });
});

type Tx = typeof transactions.$inferInsert;
const tx = (id: string, over: Partial<Tx> = {}): Tx => ({
  id, connectionId: CONN, accountId: "chk", amount: "10", date: "2026-11-01", pending: false,
  name: `NAME ${id}`, merchantName: null, plaidCategoryPrimary: "GENERAL_MERCHANDISE", ...over,
});
const categories = async () =>
  Object.fromEntries((await db.select({ id: transactions.id, c: transactions.category }).from(transactions)).map((r) => [r.id, r.c]));

test("Plaid's 16 primary categories, labelled the same way in code and in the migration's backfill", async () => {
  expect(PLAID_CATEGORIES).toHaveLength(16);
  expect(categoryLabel("FOOD_AND_DRINK")).toBe("Food and drink");
  expect(categoryLabel(null)).toBeNull();
  for (const code of ["FOOD_AND_DRINK", "GOVERNMENT_AND_NON_PROFIT", "INCOME"]) {
    const { rows } = (await db.execute(
      sql`select upper(left(${code}::text, 1)) || lower(replace(substr(${code}::text, 2), '_', ' ')) as l`,
    )) as unknown as { rows: { l: string }[] };
    expect(rows[0].l).toBe(categoryLabel(code));
  }
});

test("Transactions start with Plaid's category; rules take priority, newest first; overrides beat rules", async () => {
  await db.insert(transactions).values([
    tx("plain", { plaidCategoryPrimary: "TRAVEL" }),
    tx("none", { plaidCategoryPrimary: null }),
    tx("coffee", { merchantName: "Blue Bottle Coffee" }),
    tx("both", { name: "BLUE BOTTLE SAFEWAY" }),
    tx("mine", { merchantName: "Blue Bottle", categoryOverride: "Gifts" }),
  ]);
  await applyCategories(db, [
    { contains: "blue bottle", category: "Coffee" },
    { contains: "Safeway", category: "Groceries" },
  ]);
  expect(await categories()).toEqual({ plain: "Travel", none: null, coffee: "Coffee", both: "Groceries", mine: "Gifts" });
});

test("a Posted transaction keeps the override made on its Pending transaction", async () => {
  await db.insert(transactions).values([
    tx("p1", { pending: true, categoryOverride: "Gifts", removedAt: new Date() }),
    tx("posted", { pendingTransactionId: "p1" }),
  ]);
  await applyCategories(db, []);
  expect((await categories()).posted).toBe("Gifts");
});

test("re-categorising one Transaction sets only that Transaction", async () => {
  await db.insert(transactions).values([tx("a", { merchantName: "Uber" }), tx("b", { merchantName: "Uber" })]);
  expect(await changeCategory(db, { id: "a", category: "  rideshare " }, file)).toBe("Changed to rideshare.");
  expect(await categories()).toEqual({ a: "rideshare", b: "General merchandise" });
  expect(await loadRules(file)).toEqual([]);
});

test("saving a rule applies it to every matching Transaction, existing and future, and reuses a Category's spelling", async () => {
  await db.insert(transactions).values([
    tx("a", { merchantName: "Uber", categoryOverride: "Old choice" }),
    tx("b", { name: "UBER 072515 SF**POOL**" }),
    tx("c", { name: "LYFT" }),
  ]);
  const msg = await changeCategory(db, { id: "a", category: "TRANSPORTATION", contains: " uber " }, file);
  expect(msg).toBe("Saved the rule. 2 Transactions changed to Transportation.");
  expect(await loadRules(file)).toEqual([{ contains: "uber", category: "Transportation" }]);
  expect(await categories()).toEqual({ a: "Transportation", b: "Transportation", c: "General merchandise" });

  // A future Transaction, as Sync would insert it, picks the rule up on the next apply.
  await db.insert(transactions).values(tx("d", { merchantName: "Uber Eats" }));
  await applyCategories(db, await loadRules(file));
  expect((await categories()).d).toBe("Transportation");
});

test("changeCategory rejects bad input", async () => {
  await db.insert(transactions).values(tx("a", { merchantName: "Uber" }));
  const err = (input: Parameters<typeof changeCategory>[1]) => expect(changeCategory(db, input, file)).rejects.toThrow(CategoryError);
  await err({ id: "missing", category: "X" });
  await err({ id: "a", category: "   " });
  await err({ id: "a", category: "x".repeat(61) });
  await err({ id: "a", category: "Travel", contains: "u" });
  await err({ id: "a", category: "Travel", contains: "lyft" });
  expect(await loadRules(file)).toEqual([]);
});

test("rules file: missing means none, malformed throws, writes leave no temporary file", async () => {
  expect(await loadRules(file)).toEqual([]);
  await addRule({ contains: "safeway", category: "Groceries" }, file);
  await addRule({ contains: "uber", category: "Transportation" }, file);
  expect(JSON.parse(await readFile(file, "utf8")).rules).toHaveLength(2);
  expect(await readdir(path.dirname(file))).toEqual(["categorization-rules.json"]);

  for (const bad of ["{not json", '{"rules": {}}', '{"rules": [{"contains": "", "category": "X"}]}', '{"rules": [{"contains": "a"}]}']) {
    await writeFile(file, bad);
    await expect(loadRules(file)).rejects.toThrow(CategoryError);
  }
});

test("the example rules file is valid", async () => {
  expect(await loadRules(path.join(process.cwd(), "data", "categorization-rules.json.example"))).toHaveLength(3);
});
