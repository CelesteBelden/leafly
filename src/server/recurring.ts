import { and, eq, gt, inArray, isNull } from "drizzle-orm";
import type { Db } from "./db";
import { accounts, connections, recurringDecisions, transactions } from "./db/schema";

/**
 * Recurring charges, detected from Transaction history: the same merchant, a similar amount,
 * at a regular interval. Recomputed on demand; only the owner's decisions are stored.
 */

export const FREQUENCIES = [
  { name: "Weekly", days: 7, min: 6, max: 8, perYear: 52 },
  { name: "Every 2 weeks", days: 14, min: 13, max: 16, perYear: 26 },
  { name: "Monthly", days: 30.4, min: 26, max: 35, perYear: 12 },
  { name: "Every 3 months", days: 91, min: 80, max: 100, perYear: 4 },
  { name: "Yearly", days: 365, min: 350, max: 380, perYear: 1 },
] as const;

export type Decision = "confirmed" | "dismissed";

export type RecurringCharge = {
  merchantKey: string;
  merchant: string;
  category: string | null;
  frequency: (typeof FREQUENCIES)[number]["name"];
  charges: number;
  lastAmount: number;
  lastDate: string;
  yearlyCost: number;
  /** No charge for 1.5 intervals past the last one: perhaps cancelled. */
  overdue: boolean;
  decision: Decision | null;
};

/** "Netflix.com 0123" and "NETFLIX.COM 0456" are the same merchant. */
export function merchantKey(merchantName: string | null, name: string): string {
  return (merchantName ?? name)
    .toLowerCase()
    .replace(/[^a-z]+/g, " ")
    .trim();
}

const DAY = 86_400_000;
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

type Charge = { date: string; amount: number; merchant: string; category: string | null };

/** The pattern in one merchant's charges, if they recur. Pure, for testing. */
export function detect(charges: Charge[], today: string) {
  if (charges.length < 2) return null;
  // Similar amount: within 20% (at least $1) of the typical charge, so price changes still match.
  const typical = median(charges.map((c) => c.amount));
  const kept = charges
    .filter((c) => Math.abs(c.amount - typical) <= Math.max(typical * 0.2, 1))
    .sort((a, b) => a.date.localeCompare(b.date));
  const gaps = kept.slice(1).map((c, i) => days(kept[i].date, c.date));
  if (gaps.length === 0) return null;
  const gap = median(gaps);
  const freq = FREQUENCIES.find((f) => gap >= f.min && gap <= f.max);
  // Three charges at least (two for yearly, as 24 months of history holds only two), and
  // three in four gaps regular, which tolerates a skipped or doubled charge.
  if (!freq || kept.length < (freq.name === "Yearly" ? 2 : 3)) return null;
  if (gaps.filter((g) => g >= freq.min && g <= freq.max).length < gaps.length * 0.75) return null;
  const last = kept.at(-1)!;
  return {
    merchant: last.merchant,
    category: last.category,
    frequency: freq.name,
    charges: kept.length,
    lastAmount: last.amount,
    lastDate: last.date,
    yearlyCost: Math.round(last.amount * freq.perYear * 100) / 100,
    overdue: days(last.date, today) > freq.days * 1.5,
  };
}

/**
 * Every Recurring charge in one Plaid environment's bank and credit card Accounts, with the
 * owner's decision, largest yearly cost first. Posted charges only: a Pending one may change.
 */
export async function listRecurring(db: Db, env: string, today: string): Promise<RecurringCharge[]> {
  const rows = await db
    .select({
      date: transactions.date,
      amount: transactions.amount,
      name: transactions.name,
      merchantName: transactions.merchantName,
      category: transactions.category,
    })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .innerJoin(connections, eq(connections.id, transactions.connectionId))
    .where(
      and(
        eq(connections.plaidEnv, env),
        isNull(transactions.removedAt),
        eq(transactions.pending, false),
        gt(transactions.amount, "0"),
        inArray(accounts.type, ["depository", "credit"]),
      ),
    );
  const groups = new Map<string, Charge[]>();
  for (const r of rows) {
    const key = merchantKey(r.merchantName, r.name);
    if (!key) continue;
    const list = groups.get(key) ?? [];
    groups.set(key, list);
    list.push({ date: r.date, amount: Number(r.amount), merchant: r.merchantName ?? r.name, category: r.category });
  }
  const decisions = new Map(
    (await db.select().from(recurringDecisions).where(eq(recurringDecisions.plaidEnv, env))).map((d) => [
      d.merchantKey,
      d.status as Decision,
    ]),
  );
  const found: RecurringCharge[] = [];
  for (const [key, charges] of groups) {
    const r = detect(charges, today);
    if (r) found.push({ merchantKey: key, ...r, decision: decisions.get(key) ?? null });
  }
  return found.sort((a, b) => b.yearlyCost - a.yearlyCost);
}

/** Records the owner's decision on one Recurring charge, or clears it with `null`. */
export async function decideRecurring(db: Db, env: string, key: string, decision: Decision | null): Promise<void> {
  if (decision === null) {
    await db
      .delete(recurringDecisions)
      .where(and(eq(recurringDecisions.plaidEnv, env), eq(recurringDecisions.merchantKey, key)));
    return;
  }
  await db
    .insert(recurringDecisions)
    .values({ plaidEnv: env, merchantKey: key, status: decision })
    .onConflictDoUpdate({
      target: [recurringDecisions.plaidEnv, recurringDecisions.merchantKey],
      set: { status: decision, decidedAt: new Date() },
    });
}
