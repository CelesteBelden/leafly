import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { openDb, type Db } from "./db";
import { accounts, connections, transactions } from "./db/schema";
import { monthLabel, monthlySpending, monthRange, nextMonth } from "./spending";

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
    { id: "chk", connectionId: SANDBOX, name: "Checking", type: "depository" },
    { id: "card", connectionId: SANDBOX, name: "Credit Card", type: "credit" },
    { id: "ira", connectionId: SANDBOX, name: "IRA", type: "investment" },
    { id: "real", connectionId: PROD, name: "Real Checking", type: "depository" },
  ]);
});

let n = 0;
type Tx = typeof transactions.$inferInsert;
const tx = (amount: number, category: string | null, over: Partial<Tx> = {}): Tx => ({
  id: `t${n++}`, connectionId: SANDBOX, accountId: "chk", amount: String(amount), date: "2026-11-05",
  name: "X", pending: false, category, ...over,
});

test("splits money out (spending, by Category) from money in (income), and Cash flow is the difference", async () => {
  await db.insert(transactions).values([
    tx(-3000, "Income"),
    tx(-20, "Food and drink"), // a refund counts as money in
    tx(120.5, "Food and drink", { accountId: "card" }),
    tx(30.25, "Food and drink"),
    tx(400, "Rent and utilities"),
    tx(9.99, null),
    tx(5, "Coffee", { pending: true }),
  ]);
  const [m] = await monthlySpending(db, "sandbox");
  expect(m).toEqual({
    month: "2026-11",
    income: 3020,
    incomeSources: [
      { category: "Income", amount: 3000 },
      { category: "Food and drink", amount: 20 },
    ],
    spending: 565.74,
    cashFlow: 2454.26,
    categories: [
      { category: "Rent and utilities", amount: 400 },
      { category: "Food and drink", amount: 150.75 },
      { category: "Uncategorized", amount: 9.99 },
      { category: "Coffee", amount: 5 },
    ],
  });
});

test("leaves out transfers, credit card payments, investment Accounts, Removed transactions and the other environment", async () => {
  await db.insert(transactions).values([
    tx(50, "Food and drink"),
    tx(500, "Transfer out"),
    tx(-500, "Transfer in", { accountId: "card" }),
    tx(300, "Loan payments", { plaidCategoryDetailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }),
    tx(1200, "Loan payments", { plaidCategoryDetailed: "LOAN_PAYMENTS_MORTGAGE_PAYMENT" }),
    tx(200, "Rent", { plaidCategoryDetailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }), // re-categorised by the owner: counts
    tx(1000, "General merchandise", { accountId: "ira" }),
    tx(70, "Food and drink", { removedAt: new Date() }),
    tx(999, "Food and drink", { connectionId: PROD, accountId: "real" }),
  ]);
  const [m] = await monthlySpending(db, "sandbox");
  expect(m.spending).toBe(1450);
  expect(m.income).toBe(0);
  expect(m.categories.map((c) => c.category)).toEqual(["Loan payments", "Rent", "Food and drink"]);
});

test("every month from first to last, with empty months as zero", async () => {
  await db.insert(transactions).values([tx(10, "Travel", { date: "2025-11-30" }), tx(20, "Travel", { date: "2026-02-01" })]);
  const months = await monthlySpending(db, "sandbox");
  expect(months.map((m) => [m.month, m.spending])).toEqual([["2025-11", 10], ["2025-12", 0], ["2026-01", 0], ["2026-02", 20]]);
  expect(await monthlySpending(db, "production")).toEqual([]);
});

test("month helpers", () => {
  expect(nextMonth("2025-12")).toBe("2026-01");
  expect(nextMonth("2026-09")).toBe("2026-10");
  expect(monthRange("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
  expect(monthLabel("2026-01")).toBe("January 2026");
  expect(monthLabel("2026-11", true)).toBe("Nov");
});
