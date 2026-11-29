import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { openDb, type Db } from "./db";
import { accounts, connections, netWorthSnapshots } from "./db/schema";
import { dailyNetWorth, localDate, recordSnapshot } from "./net-worth";

let db: Db;
let close: () => Promise<void>;
const SANDBOX = "00000000-0000-4000-8000-000000000001";
const GONE = "00000000-0000-4000-8000-000000000002";

beforeAll(async () => ({ db, close } = await openDb()));
afterAll(() => close());
beforeEach(async () => {
  await db.delete(netWorthSnapshots);
  await db.delete(accounts);
  await db.delete(connections);
  await db.insert(connections).values([
    { id: SANDBOX, plaidItemId: "item-1", institutionId: "ins_1", institutionName: "First Platypus Bank", kind: "bank", plaidEnv: "sandbox" },
    { id: GONE, plaidItemId: "item-2", institutionId: "ins_2", institutionName: "Old Bank", kind: "bank", plaidEnv: "sandbox", removedAt: new Date() },
  ]);
  await db.insert(accounts).values([
    { id: "chk", connectionId: SANDBOX, name: "Checking", type: "depository", currentBalance: "1000" },
    { id: "ira", connectionId: SANDBOX, name: "IRA", type: "investment", currentBalance: "5000" },
    { id: "card", connectionId: SANDBOX, name: "Card", type: "credit", currentBalance: "250" },
    { id: "old", connectionId: GONE, name: "Old Checking", type: "depository", currentBalance: "99999" },
  ]);
});

const at = (iso: string) => new Date(iso);

test("records Net worth by Account type from active Connections, and appends rather than updates", async () => {
  expect(await recordSnapshot(db, "sandbox", at("2026-11-27T09:00:00"))).toBe(true);
  await db.update(accounts).set({ currentBalance: "1200" }).where(eq(accounts.id, "chk"));
  await recordSnapshot(db, "sandbox", at("2026-11-27T18:00:00"));
  await recordSnapshot(db, "sandbox", at("2026-11-28T09:00:00"));

  expect(await db.select().from(netWorthSnapshots)).toHaveLength(3);
  // A day's snapshot is its latest.
  expect(await dailyNetWorth(db, "sandbox")).toEqual([
    { date: "2026-11-27", cash: 1200, investments: 5000, otherAssets: 0, creditCards: 250, loans: 0, netWorth: 5950 },
    { date: "2026-11-28", cash: 1200, investments: 5000, otherAssets: 0, creditCards: 250, loans: 0, netWorth: 5950 },
  ]);
  expect(await dailyNetWorth(db, "production")).toEqual([]);
});

test("records nothing without Accounts", async () => {
  expect(await recordSnapshot(db, "production", at("2026-11-28T09:00:00"))).toBe(false);
  expect(await db.select().from(netWorthSnapshots)).toHaveLength(0);
});

test("localDate uses the local calendar day", () => {
  expect(localDate(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
});
