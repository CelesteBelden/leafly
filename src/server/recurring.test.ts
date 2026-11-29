import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { openDb, type Db } from "./db";
import { accounts, connections, recurringDecisions, transactions } from "./db/schema";
import { decideRecurring, detect, listRecurring, merchantKey } from "./recurring";

const c = (date: string, amount: number, merchant = "Netflix") => ({ date, amount, merchant, category: "Entertainment" });
const monthly = (n: number, amount = 15.49, from = [2026, 0, 3]) =>
  Array.from({ length: n }, (_, i) => c(new Date(Date.UTC(from[0], from[1] + i, from[2])).toISOString().slice(0, 10), amount));

test("merchant keys ignore case, digits and punctuation", () => {
  expect(merchantKey(null, "UBER 072515 SF**POOL**")).toBe(merchantKey(null, "Uber 081215 sf pool"));
  expect(merchantKey("Netflix.com", "ignored")).toBe("netflix com");
});

test("detects a monthly charge, its yearly cost, and when it may have stopped", () => {
  const r = detect(monthly(6), "2026-07-10");
  expect(r).toMatchObject({ frequency: "Monthly", charges: 6, lastAmount: 15.49, lastDate: "2026-06-03", yearlyCost: 185.88, overdue: false });
  expect(detect(monthly(6), "2026-08-20")?.overdue).toBe(true);
});

test("tolerates a price change and one skipped month; ignores one-off charges at the same merchant", () => {
  const list = [...monthly(4, 15.49), ...monthly(3, 17.99, [2026, 4, 3]), c("2026-03-15", 120)];
  const r = detect(list.filter((x) => x.date !== "2026-02-03"), "2026-08-10");
  expect(r).toMatchObject({ frequency: "Monthly", lastAmount: 17.99, charges: 6 });
});

test("other frequencies, and what isn't recurring", () => {
  const weekly = Array.from({ length: 8 }, (_, i) => c(new Date(Date.UTC(2026, 0, 1 + 7 * i)).toISOString().slice(0, 10), 9));
  expect(detect(weekly, "2026-03-01")?.frequency).toBe("Weekly");
  expect(detect([c("2025-03-01", 99), c("2026-03-02", 99)], "2026-04-01")).toMatchObject({ frequency: "Yearly", yearlyCost: 99 });
  expect(detect(monthly(2), "2026-03-10")).toBeNull(); // two monthly charges aren't enough
  expect(detect([c("2026-01-01", 40), c("2026-01-09", 41), c("2026-02-20", 39), c("2026-02-25", 40)], "2026-03-01")).toBeNull();
  expect(detect([c("2026-01-03", 5), c("2026-02-03", 80), c("2026-03-03", 300)], "2026-04-01")).toBeNull();
});

let db: Db;
let close: () => Promise<void>;
const CONN = "00000000-0000-4000-8000-000000000001";
beforeAll(async () => ({ db, close } = await openDb()));
afterAll(() => close());
beforeEach(async () => {
  await db.delete(recurringDecisions);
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
const row = (date: string, amount: number, over: Partial<typeof transactions.$inferInsert> = {}) => ({
  id: `t${n++}`, connectionId: CONN, accountId: "chk", amount: String(amount), date, name: `NETFLIX.COM ${n}`,
  merchantName: null, pending: false, ...over,
});

test("lists Recurring charges from posted bank charges, with the owner's decisions", async () => {
  await db.insert(transactions).values([
    row("2026-08-03", 15.49), row("2026-09-03", 15.49), row("2026-10-03", 15.49), row("2026-11-03", 15.49),
    row("2026-11-20", -15.49), // a refund isn't a charge
    row("2026-11-25", 15.49, { removedAt: new Date() }),
    row("2026-11-26", 15.49, { pending: true }),
    ...["2026-08-01", "2026-09-01", "2026-10-01"].map((d) => row(d, 500, { accountId: "ira", name: "CONTRIBUTION" })),
  ]);
  let list = await listRecurring(db, "sandbox", "2026-11-28");
  expect(list).toMatchObject([{ merchantKey: "netflix com", frequency: "Monthly", charges: 4, decision: null }]);

  await decideRecurring(db, "sandbox", "netflix com", "confirmed");
  await decideRecurring(db, "sandbox", "netflix com", "dismissed");
  list = await listRecurring(db, "sandbox", "2026-11-28");
  expect(list[0].decision).toBe("dismissed");
  await decideRecurring(db, "sandbox", "netflix com", null);
  expect((await listRecurring(db, "sandbox", "2026-11-28"))[0].decision).toBeNull();
  expect(await listRecurring(db, "production", "2026-11-28")).toEqual([]);
});
