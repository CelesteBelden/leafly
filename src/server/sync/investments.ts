import { and, eq, isNull, notInArray, sql } from "drizzle-orm";
import { ConnectionError, plaidCall, requireToken, upsertAccounts, type Deps, type DbOrTx } from "../connections";
import { connections, holdings, investmentTransactions, plaidPayloads, securities } from "../db/schema";
import type { Plaid } from "../plaid/client";

type HoldingsResponse = Awaited<ReturnType<Plaid["investments"]["getHoldings"]>>;
type TxPage = Awaited<ReturnType<Plaid["investments"]["getTransactions"]>>;
type TxResponse = TxPage["response"];
type PlaidSecurity = HoldingsResponse["securities"][number];

export type InvestmentsSyncResult =
  | { status: "ok"; holdings: number; investmentTransactions: number }
  /** Plaid is still preparing a new Connection's investment data; a later Sync picks it up. */
  | { status: "preparing" };

const HISTORY_DAYS = 730;
/** Re-fetch this many days before the last covered date, to catch late corrections. */
const OVERLAP_DAYS = 30;
const PAGE_SIZE = 500;

/**
 * Syncs a Connection's Holdings, Securities and investment Transactions. Everything from one
 * Sync is applied in one database transaction. Never calls /investments/refresh, which is
 * capped at 20 a day per Connection (docs/research/plaid-fidelity-and-quotes.md); Sync now
 * calls it first, through refreshInvestments in schedule.ts.
 */
export async function pullInvestments(deps: Deps, connectionId: string): Promise<InvestmentsSyncResult> {
  const accessToken = await requireToken(deps, connectionId);
  const [conn] = await deps.db.select().from(connections).where(eq(connections.id, connectionId));
  const now = deps.now?.() ?? new Date();
  const today = isoDate(now);
  const startDate = conn.investmentsSyncedThrough
    ? isoDate(addDays(new Date(conn.investmentsSyncedThrough), -OVERLAP_DAYS))
    : isoDate(addDays(now, -HISTORY_DAYS));

  let holdingsRes: HoldingsResponse;
  let txPages: TxResponse[];
  try {
    holdingsRes = await plaidCall(() => deps.plaid.investments.getHoldings({ access_token: accessToken }));
    txPages = await fetchTransactionPages(deps.plaid, accessToken, startDate, today);
  } catch (e) {
    if (e instanceof ConnectionError && e.code === "PRODUCT_NOT_READY") return { status: "preparing" };
    throw e;
  }

  await deps.db.transaction(async (tx) => {
    await tx.insert(plaidPayloads).values({ connectionId, endpoint: "/investments/holdings/get", payload: holdingsRes });
    for (const p of txPages) {
      await tx.insert(plaidPayloads).values({ connectionId, endpoint: "/investments/transactions/get", payload: p });
    }

    await upsertAccounts(tx, connectionId, holdingsRes.accounts, now);
    await upsertSecurities(tx, [...holdingsRes.securities, ...txPages.flatMap((p) => p.securities)], now);

    for (const h of holdingsRes.holdings) {
      const row = {
        connectionId,
        quantity: num(h.quantity),
        institutionPrice: num(h.institution_price),
        institutionPriceAsOf: h.institution_price_as_of ?? null,
        institutionValue: num(h.institution_value),
        costBasis: num(h.cost_basis),
        isoCurrencyCode: h.iso_currency_code ?? null,
        updatedAt: now,
        removedAt: null,
      };
      await tx
        .insert(holdings)
        .values({ accountId: h.account_id, securityId: h.security_id, ...row })
        .onConflictDoUpdate({ target: [holdings.accountId, holdings.securityId], set: row });
    }
    // Holdings Plaid no longer reports for this Connection are no longer held.
    const current = holdingsRes.holdings.map((h) => `${h.account_id}|${h.security_id}`);
    await tx
      .update(holdings)
      .set({ removedAt: now, updatedAt: now })
      .where(
        and(
          eq(holdings.connectionId, connectionId),
          isNull(holdings.removedAt),
          current.length > 0
            ? notInArray(sql`${holdings.accountId} || '|' || ${holdings.securityId}`, current)
            : sql`true`,
        ),
      );

    for (const t of txPages.flatMap((p) => p.investment_transactions)) {
      const row = {
        connectionId,
        accountId: t.account_id,
        securityId: t.security_id ?? null,
        date: t.date,
        name: t.name ?? null,
        quantity: num(t.quantity),
        amount: num(t.amount),
        price: num(t.price),
        fees: num(t.fees),
        type: t.type ? String(t.type) : null,
        subtype: t.subtype ? String(t.subtype) : null,
        cancelTransactionId: t.cancel_transaction_id ?? null,
        isoCurrencyCode: t.iso_currency_code ?? null,
        updatedAt: now,
      };
      await tx
        .insert(investmentTransactions)
        .values({ id: t.investment_transaction_id, ...row })
        .onConflictDoUpdate({ target: investmentTransactions.id, set: row });
    }

    await tx
      .update(connections)
      .set({ investmentsSyncedThrough: today, lastSyncedAt: now })
      .where(eq(connections.id, connectionId));
  });

  return {
    status: "ok",
    holdings: holdingsRes.holdings.length,
    investmentTransactions: txPages.reduce((n, p) => n + p.investment_transactions.length, 0),
  };
}

async function fetchTransactionPages(plaid: Plaid, accessToken: string, start: string, end: string) {
  const pages: TxResponse[] = [];
  let page = await plaidCall(() =>
    plaid.investments.getTransactions({
      access_token: accessToken,
      start_date: start,
      end_date: end,
      options: { count: PAGE_SIZE },
    }),
  );
  pages.push(page.response);
  while (page.hasNextPage()) {
    page = await plaidCall(() => page.getNextPage());
    pages.push(page.response);
  }
  return pages;
}

async function upsertSecurities(tx: DbOrTx, list: PlaidSecurity[], now: Date) {
  const seen = new Set<string>();
  for (const s of list) {
    if (seen.has(s.security_id)) continue;
    seen.add(s.security_id);
    const row = {
      name: s.name ?? null,
      tickerSymbol: s.ticker_symbol ?? null,
      type: s.type ?? null,
      subtype: s.subtype ?? null,
      isCashEquivalent: s.is_cash_equivalent ?? null,
      closePrice: num(s.close_price),
      closePriceAsOf: s.close_price_as_of ?? null,
      isoCurrencyCode: s.iso_currency_code ?? null,
      sector: s.sector ?? null,
      industry: s.industry ?? null,
      updatedAt: now,
    };
    await tx.insert(securities).values({ id: s.security_id, ...row }).onConflictDoUpdate({ target: securities.id, set: row });
  }
}

const num = (n: number | null | undefined) => (n === null || n === undefined ? null : String(n));
const isoDate = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, days: number) => new Date(d.getTime() + days * 86_400_000);

export type HoldingWithSecurity = typeof holdings.$inferSelect & { security: typeof securities.$inferSelect };

/** A Connection's current Holdings (not removed), largest value first. */
export async function listHoldings(db: DbOrTx, connectionId: string): Promise<HoldingWithSecurity[]> {
  const rows = await db
    .select({ holding: holdings, security: securities })
    .from(holdings)
    .innerJoin(securities, eq(holdings.securityId, securities.id))
    .where(and(eq(holdings.connectionId, connectionId), isNull(holdings.removedAt)))
    .orderBy(sql`${holdings.institutionValue} desc nulls last`);
  return rows.map((r) => ({ ...r.holding, security: r.security }));
}
