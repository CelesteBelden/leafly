import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { summarizeBalances } from "./balances";
import type { Db } from "./db";
import { accounts, connections, netWorthSnapshots } from "./db/schema";

/** One day's Net worth and its parts, by Account type. Liabilities are positive amounts owed. */
export type NetWorthPoint = {
  date: string;
  cash: number;
  investments: number;
  otherAssets: number;
  creditCards: number;
  loans: number;
  netWorth: number;
};

/** YYYY-MM-DD in the server's (the owner's) time zone. */
export function localDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Appends a snapshot of the current Balances of every active Connection's Accounts in one
 * Plaid environment. Does nothing when there are no Accounts.
 */
export async function recordSnapshot(db: Db, env: string, now: Date): Promise<boolean> {
  const list = await db
    .select({ type: accounts.type, currentBalance: accounts.currentBalance })
    .from(accounts)
    .innerJoin(connections, eq(connections.id, accounts.connectionId))
    .where(and(eq(connections.plaidEnv, env), isNull(connections.removedAt)));
  if (list.length === 0) return false;
  const s = summarizeBalances(list);
  await db.insert(netWorthSnapshots).values({
    plaidEnv: env,
    date: localDate(now),
    cash: String(s.cash),
    investments: String(s.investments),
    otherAssets: String(s.otherAssets),
    creditCards: String(s.creditCards),
    loans: String(s.loans),
    netWorth: String(s.netWorth),
    takenAt: now,
  });
  return true;
}

/** Each day's latest snapshot, oldest first. */
export async function dailyNetWorth(db: Db, env: string): Promise<NetWorthPoint[]> {
  const rows = await db
    .selectDistinctOn([netWorthSnapshots.date])
    .from(netWorthSnapshots)
    .where(eq(netWorthSnapshots.plaidEnv, env))
    .orderBy(asc(netWorthSnapshots.date), desc(netWorthSnapshots.takenAt), desc(netWorthSnapshots.id));
  return rows.map((r) => ({
    date: r.date,
    cash: Number(r.cash),
    investments: Number(r.investments),
    otherAssets: Number(r.otherAssets),
    creditCards: Number(r.creditCards),
    loans: Number(r.loans),
    netWorth: Number(r.netWorth),
  }));
}
