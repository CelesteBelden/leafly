import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { categoryLabel } from "./categories";
import type { Db } from "./db";
import { accounts, connections, transactions } from "./db/schema";

/**
 * Spending, income and Cash flow by month, from bank and credit card Accounts.
 *
 * - Money out is spending; money in (pay, refunds, interest) is income. Splitting by sign
 *   keeps the owner's own Category names from changing what counts as income.
 * - Moving money between the owner's own Accounts isn't either: Transactions in Plaid's
 *   Transfer in / Transfer out Categories, and credit card payments still in Loan payments
 *   (the card's own Transactions already count that spending). Re-categorising one of them
 *   makes it count.
 * - Investment and loan Accounts are left out: buying a Security or paying down a loan
 *   moves money rather than spending it.
 * - Removed transactions are left out; Pending ones count until their Posted one replaces them.
 */
export type MonthSummary = {
  /** YYYY-MM */
  month: string;
  income: number;
  /** Income per Category, largest first. */
  incomeSources: { category: string; amount: number }[];
  spending: number;
  /** Income minus spending (see GLOSSARY.md). */
  cashFlow: number;
  /** Spending per Category, largest first. */
  categories: { category: string; amount: number }[];
};

const TRANSFERS = new Set([categoryLabel("TRANSFER_IN"), categoryLabel("TRANSFER_OUT")]);
const LOAN_PAYMENTS = categoryLabel("LOAN_PAYMENTS");

export function isTransfer(category: string | null, plaidDetailed: string | null): boolean {
  return TRANSFERS.has(category) || (category === LOAN_PAYMENTS && plaidDetailed === "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT");
}

const cents = (n: number) => Math.round(n * 100) / 100;

/** Every month from the first with Transactions to the last, gaps filled with zeros, oldest first. */
export async function monthlySpending(db: Db, env: string): Promise<MonthSummary[]> {
  const month = sql<string>`to_char(${transactions.date}, 'YYYY-MM')`;
  const rows = await db
    .select({
      month,
      category: transactions.category,
      detailed: transactions.plaidCategoryDetailed,
      out: sql<string>`sum(case when ${transactions.amount} > 0 then ${transactions.amount} else 0 end)`,
      in: sql<string>`sum(case when ${transactions.amount} < 0 then -${transactions.amount} else 0 end)`,
    })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .innerJoin(connections, eq(connections.id, transactions.connectionId))
    .where(and(eq(connections.plaidEnv, env), isNull(transactions.removedAt), inArray(accounts.type, ["depository", "credit"])))
    .groupBy(month, transactions.category, transactions.plaidCategoryDetailed);

  const byMonth = new Map<string, { income: number; byIncome: Map<string, number>; byCategory: Map<string, number> }>();
  for (const r of rows) {
    if (isTransfer(r.category, r.detailed)) continue;
    const m = byMonth.get(r.month) ?? { income: 0, byIncome: new Map(), byCategory: new Map() };
    byMonth.set(r.month, m);
    m.income += Number(r.in);
    const name = r.category ?? "Uncategorized";
    const into = Number(r.in);
    if (into > 0) m.byIncome.set(name, (m.byIncome.get(name) ?? 0) + into);
    const out = Number(r.out);
    if (out > 0) m.byCategory.set(name, (m.byCategory.get(name) ?? 0) + out);
  }
  if (byMonth.size === 0) return [];

  const keys = [...byMonth.keys()].sort();
  const result: MonthSummary[] = [];
  for (let m = keys[0]; m <= keys.at(-1)!; m = nextMonth(m)) {
    const s = byMonth.get(m);
    const byAmount = (map?: Map<string, number>) =>
      [...(map ?? [])].map(([category, amount]) => ({ category, amount: cents(amount) })).sort((a, b) => b.amount - a.amount);
    const categories = byAmount(s?.byCategory);
    const spending = cents(categories.reduce((t, c) => t + c.amount, 0));
    const income = cents(s?.income ?? 0);
    result.push({ month: m, income, incomeSources: byAmount(s?.byIncome), spending, cashFlow: cents(income - spending), categories });
  }
  return result;
}

export function nextMonth(m: string): string {
  const [y, mo] = m.split("-").map(Number);
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
}

/** "2026-11" as "November 2026", or "Nov" with `short`. */
export function monthLabel(m: string, short = false): string {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleString("en-US", {
    month: short ? "short" : "long",
    ...(short ? {} : { year: "numeric" }),
    timeZone: "UTC",
  });
}

/** The first and last dates of a month, for linking to its Transactions. */
export function monthRange(m: string): { from: string; to: string } {
  const [y, mo] = m.split("-").map(Number);
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return { from: `${m}-01`, to: `${m}-${String(last).padStart(2, "0")}` };
}
