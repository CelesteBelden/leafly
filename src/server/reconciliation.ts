import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { Db } from "./db";
import { investmentTransactions, proposals, proposalTrades, securities } from "./db/schema";
import { addTradingDays, newYorkDate } from "./trading-days";

/**
 * Reconciliation (GLOSSARY.md): after each Sync, matches an approved Proposal's Order tickets
 * to the Fills Plaid reports, since the owner places Orders by hand (docs/adr/0003). A
 * Proposal whose tickets are all matched is filled; an Approval with no Fill after 3 trading
 * days is an Unmatched approval (and can still become filled if the Fill shows up later).
 */

/** Plaid reports fractional fills and rounding, so quantities within 2% match. */
const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(Math.abs(b) * 0.02, 0.0001);

export async function reconcile(db: Db, env: string, now = new Date()): Promise<{ filled: number; unmatched: number }> {
  const open = await db
    .select()
    .from(proposals)
    .where(and(eq(proposals.plaidEnv, env), inArray(proposals.status, ["approved", "unmatched"]), isNotNull(proposals.decidedAt)));
  let filled = 0;
  let unmatched = 0;
  for (const p of open) {
    const trades = await db.select().from(proposalTrades).where(eq(proposalTrades.proposalId, p.id));
    const approvedOn = newYorkDate(p.decidedAt!);
    for (const t of trades.filter((x) => !x.fillTransactionId)) {
      const candidates = await db
        .select({ id: investmentTransactions.id, type: investmentTransactions.type, quantity: investmentTransactions.quantity, date: investmentTransactions.date })
        .from(investmentTransactions)
        .innerJoin(securities, eq(securities.id, investmentTransactions.securityId))
        .where(and(eq(investmentTransactions.accountId, t.accountId), eq(securities.tickerSymbol, t.tickerSymbol)));
      // Each Fill matches one ticket, so skip any already used.
      const used = new Set(
        (await db.select({ id: proposalTrades.fillTransactionId }).from(proposalTrades).where(isNotNull(proposalTrades.fillTransactionId))).map((r) => r.id),
      );
      const fill = candidates
        .filter((c) => !used.has(c.id) && c.type === t.action && c.date >= approvedOn && close(Math.abs(Number(c.quantity ?? 0)), Number(t.quantity)))
        .sort((a, b) => a.date.localeCompare(b.date))[0];
      if (fill) {
        await db.update(proposalTrades).set({ fillTransactionId: fill.id }).where(eq(proposalTrades.id, t.id));
        t.fillTransactionId = fill.id;
      }
    }
    const next = trades.every((t) => t.fillTransactionId)
      ? "filled"
      : newYorkDate(now) > addTradingDays(approvedOn, 3)
        ? "unmatched"
        : p.status;
    if (next !== p.status) {
      await db.update(proposals).set({ status: next }).where(eq(proposals.id, p.id));
      if (next === "filled") filled++;
      else unmatched++;
    }
  }
  return { filled, unmatched };
}
