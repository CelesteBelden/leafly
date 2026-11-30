import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import { openDb, type Db } from "./db";
import { accounts, connections, goalProgress, goals, transactions } from "./db/schema";
import {
  acceptGoal,
  addGoal,
  checkGoal,
  checkGoals,
  describeSpec,
  formatMeasure,
  listGoals,
  measureValue,
  progressOf,
  rejectGoal,
  stopGoal,
  suggestGoal,
  updateGoal,
  type Facts,
} from "./goals";

const month = (m: string, income: number, spending: number, categories: [string, number][] = []) => ({
  month: m,
  income,
  incomeSources: [],
  spending,
  cashFlow: income - spending,
  categories: categories.map(([category, amount]) => ({ category, amount })),
});

const facts: Facts = {
  accounts: [
    { id: "chk", name: "Checking", type: "depository", currentBalance: 1500 },
    { id: "sav", name: "Savings", type: "depository", currentBalance: 4500 },
    { id: "brk", name: "Brokerage", type: "investment", currentBalance: 10000 },
    { id: "card", name: "Card", type: "credit", currentBalance: 800 },
  ],
  portfolioValue: 9800,
  months: [
    month("2026-08", 4000, 3000, [["Travel", 600]]),
    month("2026-09", 4000, 2000, [["Travel", 0]]),
    month("2026-10", 4000, 2500, [["Travel", 300]]),
    // The running month is left out of the averages.
    month("2026-11", 0, 9000, [["Travel", 9000]]),
  ],
  today: "2026-11-29",
};
const spec = (measure: Parameters<typeof measureValue>[0]["measure"], more: Partial<Parameters<typeof measureValue>[0]> = {}) => ({
  measure,
  accountIds: [],
  category: null,
  months: null,
  ...more,
});

test("each measure is computed from synced data, averaging only full months", () => {
  expect(measureValue(spec("balance", { accountIds: ["sav", "brk"] }), facts)).toBe(14500);
  expect(measureValue(spec("debt", { accountIds: ["card"] }), facts)).toBe(800);
  expect(measureValue(spec("net_worth"), facts)).toBe(15200);
  expect(measureValue(spec("portfolio_value"), facts)).toBe(9800);
  // $6,000 in the bank against $2,500 a month of spending over Aug to Oct.
  expect(measureValue(spec("emergency_fund", { months: 3 }), facts)).toBe(2.4);
  expect(measureValue(spec("emergency_fund", { accountIds: ["sav"], months: 1 }), facts)).toBe(1.8);
  expect(measureValue(spec("cash_flow", { months: 3 }), facts)).toBe(1500);
  expect(measureValue(spec("savings_rate", { months: 3 }), facts)).toBe(37.5);
  expect(measureValue(spec("category_spending", { category: "travel", months: 3 }), facts)).toBe(300);
  expect(measureValue(spec("balance"), facts)).toBeNull();
  expect(measureValue(spec("cash_flow", { months: 3 }), { ...facts, months: [] })).toBeNull();
});

test("descriptions and units read in the owner's terms", () => {
  expect(describeSpec(spec("debt", { accountIds: ["card"] }), facts)).toBe("Amount owed on Card");
  expect(describeSpec(spec("category_spending", { category: "Travel", months: 3 }), facts)).toBe("Average monthly spending in Travel over the last 3 full months");
  expect(describeSpec(spec("emergency_fund", { accountIds: ["sav"], months: 6 }), facts)).toBe("Months of spending Savings would cover, at the average over the last 6 full months");
  expect(formatMeasure("emergency_fund", 2.4)).toBe("2.4 months");
  expect(formatMeasure("savings_rate", 37.5)).toBe("37.5%");
  expect(formatMeasure("balance", 1200)).toBe("$1,200.00");
});

test("a Goal is checked against the owner's data", () => {
  const ok = checkGoal({ name: "  Six  months saved ", measure: "emergency_fund", accountIds: ["sav"], target: 6, targetDate: "2027-12-31", reason: "Spending averages $2,500." }, facts);
  expect(ok).toMatchObject({ name: "Six months saved", months: 6, value: 1.8, category: null });
  expect(checkGoal({ name: "Less travel", measure: "category_spending", category: "TRAVEL", target: 200 }, facts).category).toBe("Travel");
  // Accounts and Category belong only to the measures that use them.
  expect(checkGoal({ name: "Net worth", measure: "net_worth", accountIds: ["chk"], category: "Travel", target: 20000 }, facts)).toMatchObject({ accountIds: [], category: null, months: null });

  const no = (input: Parameters<typeof checkGoal>[0], message: RegExp) => expect(() => checkGoal(input, facts)).toThrow(message);
  no({ name: "", measure: "net_worth", target: 1 }, /Give the Goal a name/);
  no({ name: "x", measure: "lottery", target: 1 }, /Choose what the Goal measures/);
  no({ name: "x", measure: "balance", target: 1 }, /at least one Account/);
  no({ name: "x", measure: "balance", accountIds: ["nope"], target: 1 }, /no Account with id "nope"/);
  no({ name: "x", measure: "debt", accountIds: ["sav"], target: 0 }, /Savings isn't a credit card or loan Account/);
  no({ name: "x", measure: "emergency_fund", accountIds: ["brk"], target: 6 }, /isn't a bank Account/);
  no({ name: "x", measure: "category_spending", category: "Yachts", target: 1 }, /no spending in a Category called "Yachts"/);
  no({ name: "x", measure: "cash_flow", months: 13, target: 2000 }, /1 to 12 full months/);
  no({ name: "x", measure: "savings_rate", target: 150 }, /between -100% and 100%/);
  no({ name: "x", measure: "net_worth", target: 20000, targetDate: "2026-11-29" }, /after today/);
  no({ name: "x", measure: "net_worth", target: 20000, targetDate: "next year" }, /YYYY-MM-DD/);
  no({ name: "x", measure: "debt", accountIds: ["card"], target: 900 }, /already reached: Amount owed on Card is \$800\.00/);
  expect(() => checkGoal({ name: "x", measure: "cash_flow", target: 2000 }, { ...facts, months: [] })).toThrow(/can't measure Cash flow yet/);
});

test("progress runs from the start toward the target, checked against a straight line to the Target date", () => {
  const startedAt = new Date("2026-01-01T00:00:00");
  const g = { measure: "debt" as const, target: 0, startValue: 1200, startedAt, targetDate: "2026-12-31", achievedAt: null };
  // Halfway through the year with half paid off: on track.
  const mid = new Date("2026-07-02T12:00:00");
  expect(progressOf(g, 600, mid)).toMatchObject({ fraction: 0.5, onTrack: true, reached: false, pastTargetDate: false });
  expect(progressOf(g, 600, mid).perMonth).toBeCloseTo(100, 0);
  expect(progressOf(g, 900, mid)).toMatchObject({ fraction: 0.25, onTrack: false });
  // A Goal started moments ago, with nothing moved yet, isn't behind.
  expect(progressOf(g, 1200, new Date("2026-01-01T00:05:00")).onTrack).toBe(true);
  // Going the wrong way doesn't go below zero.
  expect(progressOf(g, 1500, mid).fraction).toBe(0);
  expect(progressOf(g, 0, mid)).toMatchObject({ fraction: 1, reached: true, onTrack: true, perMonth: null });
  expect(progressOf(g, 300, new Date("2027-01-02T12:00:00"))).toMatchObject({ pastTargetDate: true, onTrack: false });
  // No Target date: no pace.
  expect(progressOf({ ...g, targetDate: null }, 600, mid)).toMatchObject({ fraction: 0.5, onTrack: null, perMonth: null });
  // A Goal once reached stays reached.
  expect(progressOf({ ...g, achievedAt: mid }, 50, mid).reached).toBe(true);
  // Rates get no monthly amount.
  expect(progressOf({ ...g, measure: "savings_rate", target: 30, startValue: 10 }, 20, mid).perMonth).toBeNull();
});

let db: Db;
let close: () => Promise<void>;
const CONN = "00000000-0000-4000-8000-000000000001";
const now = new Date("2026-11-29T12:00:00");
beforeAll(async () => {
  ({ db, close } = await openDb());
  await db.insert(connections).values({ id: CONN, plaidItemId: "item-1", institutionId: "ins_1", institutionName: "First Platypus Bank", kind: "bank" });
  await db.insert(accounts).values([
    { id: "sav", connectionId: CONN, name: "Savings", type: "depository", currentBalance: "4500" },
    { id: "card", connectionId: CONN, name: "Card", type: "credit", currentBalance: "800" },
  ]);
  await db.insert(transactions).values({ id: "t1", connectionId: CONN, accountId: "card", amount: "120", date: "2026-10-03", name: "AIRLINE", pending: false, category: "Travel" });
});
afterAll(() => close());

test("a Suggested goal is tracked only after the owner accepts it", async () => {
  const { id, currentValue } = await suggestGoal(db, "sandbox", { name: "Pay off the Card", measure: "debt", accountIds: ["card"], target: 0, targetDate: "2027-06-30", reason: "You owe $800." }, now);
  expect(currentValue).toBe("$800.00");
  let [g] = await listGoals(db, "sandbox", now);
  expect(g).toMatchObject({ id, status: "suggested", source: "claude", startValue: null, history: [] });
  await checkGoals(db, "sandbox", now);
  expect(await db.select().from(goalProgress)).toEqual([]);

  await acceptGoal(db, "sandbox", id, now);
  [g] = await listGoals(db, "sandbox", now);
  expect(g).toMatchObject({ status: "active", startValue: 800, progress: { fraction: 0, onTrack: true }, history: [{ date: "2026-11-29", value: 800 }] });
  await expect(acceptGoal(db, "sandbox", id, now)).rejects.toThrow(/already decided/);
  // Another environment can't see it.
  expect(await listGoals(db, "production", now)).toEqual([]);

  // The card is paid off before the next Sync.
  await db.update(accounts).set({ currentBalance: "0" }).where(eq(accounts.id, "card"));
  const later = new Date("2026-12-15T09:00:00");
  expect(await checkGoals(db, "sandbox", later)).toEqual({ reached: ["Pay off the Card"] });
  [g] = await listGoals(db, "sandbox", later);
  expect(g.progress).toMatchObject({ reached: true, fraction: 1 });
  expect(g.history.map((p) => p.value)).toEqual([800, 0]);
  expect(g.achievedAt).toEqual(later);
  // Reached Goals keep being recorded but aren't reached twice.
  expect(await checkGoals(db, "sandbox", later)).toEqual({ reached: [] });
});

test("the owner rejects a suggestion, or adds, changes and stops a Goal of their own", async () => {
  const s = await suggestGoal(db, "sandbox", { name: "Less travel", measure: "category_spending", category: "travel", months: 1, target: 50 }, now);
  await rejectGoal(db, "sandbox", s.id, now);
  expect((await listGoals(db, "sandbox", now)).map((g) => g.name)).not.toContain("Less travel");

  const id = await addGoal(db, "sandbox", { name: "Savings to $6K", measure: "balance", accountIds: ["sav"], target: 6000 }, now);
  let g = (await listGoals(db, "sandbox", now)).find((x) => x.id === id)!;
  expect(g).toMatchObject({ source: "owner", status: "active", startValue: 4500, progress: { fraction: 0 } });

  await updateGoal(db, "sandbox", id, { name: "Savings to $8K", target: 8000, targetDate: "2027-11-30" }, now);
  g = (await listGoals(db, "sandbox", now)).find((x) => x.id === id)!;
  expect(g).toMatchObject({ name: "Savings to $8K", target: 8000, targetDate: "2027-11-30", startValue: 4500, achievedAt: null });
  // Lowering the target below today's value reaches it.
  await updateGoal(db, "sandbox", id, { name: "Savings to $4K", target: 4000, targetDate: null }, now);
  g = (await listGoals(db, "sandbox", now)).find((x) => x.id === id)!;
  expect(g.achievedAt).toEqual(now);

  await stopGoal(db, "sandbox", id, now);
  expect((await listGoals(db, "sandbox", now)).map((x) => x.id)).not.toContain(id);
  // The row is kept, marked.
  expect((await db.select({ status: goals.status }).from(goals).where(eq(goals.id, id)))[0].status).toBe("stopped");
  await expect(updateGoal(db, "sandbox", id, { name: "x", target: 1, targetDate: null }, now)).rejects.toThrow(/isn't being tracked/);
});
