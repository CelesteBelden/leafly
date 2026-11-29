import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type { Deps } from "./connections";
import { openDb, type Db } from "./db";
import { accounts, appSettings, connections, expectedMerchants, notifications, transactions, unusualCharges } from "./db/schema";
import type { Plaid } from "./plaid/client";
import type { SecretStore } from "./secret-store";
import { flagUnusual, getThreshold, listUnusual, markExpected, setThreshold } from "./unusual";

let db: Db;
let close: () => Promise<void>;
let sent: { title: string; body: string }[];
const CONN = "00000000-0000-4000-8000-000000000001";
const deps = (): Deps => ({
  db,
  plaid: {} as Plaid,
  secrets: {} as SecretStore,
  env: "sandbox",
  notifier: { notify: async (title, body) => void sent.push({ title, body }) },
});

beforeAll(async () => ({ db, close } = await openDb()));
afterAll(() => close());
beforeEach(async () => {
  sent = [];
  await db.delete(unusualCharges);
  await db.delete(expectedMerchants);
  await db.delete(notifications);
  await db.delete(appSettings);
  await db.delete(transactions);
  await db.delete(accounts);
  await db.delete(connections);
  await db.insert(connections).values({ id: CONN, plaidItemId: "i", institutionId: "ins_1", institutionName: "Bank", kind: "bank", plaidEnv: "sandbox" });
  await db.insert(accounts).values([
    { id: "chk", connectionId: CONN, name: "Checking", type: "depository" },
    { id: "ira", connectionId: CONN, name: "IRA", type: "investment" },
  ]);
});

let n = 0;
const NOW = new Date("2026-11-28T12:00:00Z");
/** A charge first seen now, so it's new if its date is within a week. */
const tx = (date: string, merchant: string, amount: number, over: Partial<typeof transactions.$inferInsert> = {}) => ({
  id: `t${String(n++).padStart(4, "0")}`, connectionId: CONN, accountId: "chk", amount: String(amount), date, name: merchant.toUpperCase(),
  merchantName: merchant, pending: false, firstSeenAt: NOW, ...over,
});
const flaggedIds = async () => (await db.select().from(unusualCharges)).map((u) => u.transactionId).sort();

test("flags a new charge from a merchant never paid before, once, and notifies", async () => {
  await db.insert(transactions).values([
    tx("2026-05-01", "Netflix", 15.49), tx("2026-11-25", "Netflix", 15.49), // familiar
    tx("2026-11-26", "Brand New Shop", 42), // unfamiliar and new
    tx("2026-03-01", "Old Shop", 30), // only ever charged long before it was seen: history, not new
    tx("2026-11-27", "Pending Place", 10, { pending: true }),
    tx("2026-11-27", "Payroll", -2000), // money in isn't a charge
    tx("2026-11-27", "Fidelity Buy", 900, { accountId: "ira" }),
  ]);
  expect(await flagUnusual(deps())).toBe(1);
  expect(sent).toEqual([{ title: "Unusual charge: $42.00 at Brand New Shop", body: "A merchant you haven't paid before." }]);
  expect(await flagUnusual(deps())).toBe(0); // never twice
  expect(sent).toHaveLength(1);
  expect((await db.select().from(notifications))[0]).toMatchObject({ kind: "unusual_charge", connectionId: CONN });
});

test("flags charges above the threshold, until the merchant is expected (with 20% room)", async () => {
  await setThreshold(db, 500);
  await db.insert(transactions).values([tx("2026-01-01", "Landlord", 1500), tx("2026-11-26", "Landlord", 1500), tx("2026-11-26", "Grocer", 80), tx("2026-01-01", "Grocer", 70)]);
  const ids = (await db.select().from(transactions)).filter((t) => t.date === "2026-11-26" && t.name === "LANDLORD").map((t) => t.id);
  expect(await flagUnusual(deps())).toBe(1);
  expect(await flaggedIds()).toEqual(ids);
  expect(sent[0].body).toBe("Above your $500.00 threshold.");

  expect(await listUnusual(db, "sandbox")).toHaveLength(1);
  expect(await markExpected(db, "sandbox", ids[0])).toBe(true);
  expect(await listUnusual(db, "sandbox")).toHaveLength(0);
  expect(await markExpected(db, "sandbox", "not-flagged")).toBe(false);

  await db.insert(transactions).values([tx("2026-11-27", "Landlord", 1800), tx("2026-11-27", "Landlord", 1900)]);
  await flagUnusual(deps());
  const [late] = await listUnusual(db, "sandbox");
  expect(late).toMatchObject({ amount: "1900.0000", overThreshold: true, unfamiliar: false }); // $1,800 is within 120% of $1,500
});

test("more than three at once become one summary notification", async () => {
  await db.insert(transactions).values(["A", "B", "C", "D"].map((m) => tx("2026-11-27", `Shop ${m}`, 5)));
  expect(await flagUnusual(deps())).toBe(4);
  expect(sent).toEqual([{ title: "4 Unusual charges", body: "Open Leafly's Dashboard to review them." }]);
});

test("the threshold is stored, cleared, and validated", async () => {
  expect(await getThreshold(db)).toBeNull();
  await setThreshold(db, 250);
  expect(await getThreshold(db)).toBe(250);
  await setThreshold(db, null);
  expect(await getThreshold(db)).toBeNull();
  await expect(setThreshold(db, -5)).rejects.toThrow(RangeError);
});
