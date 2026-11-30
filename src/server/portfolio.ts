import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "./db";
import { accounts, connections, holdings, securities } from "./db/schema";
import { ASSET_CLASSES, type Allocation, type AssetClass } from "./asset-classes";

export { ASSET_CLASSES, assetClassSlug, type Allocation, type AssetClass } from "./asset-classes";

/**
 * The Portfolio by Asset class (docs/adr/0008). Securities that aren't Funds are placed by
 * Plaid's type; each Fund is split by its confirmed Look-through allocation, and a Fund with
 * none yet is "not yet split" and left out of the Asset class totals rather than guessed.
 */

export const isFund = (type: string | null) => type === "etf" || type === "mutual fund";

/** Where a Security that isn't a Fund belongs. */
export function assetClassOf(s: { type: string | null; sector: string | null; isCashEquivalent: boolean | null }): AssetClass {
  if (s.type === "cash") return "Cash";
  if (s.type === "equity") return s.sector === "Real Estate" ? "Real estate" : "Stocks";
  if (s.type === "fixed income") return "Bonds";
  if (s.type === "cryptocurrency") return "Crypto";
  // Plaid's cash-equivalent flag is a fallback only: it marks some crypto too.
  return s.isCashEquivalent ? "Cash" : "Other";
}

export type PortfolioHolding = {
  accountId: string;
  account: string;
  institution: string;
  securityId: string;
  ticker: string | null;
  name: string | null;
  type: string | null;
  /** Plaid's sector, for Securities that aren't Funds. */
  sector: string | null;
  quantity: number | null;
  price: number | null;
  value: number;
};

/** One Holding's share of one Asset class: all of it, or a Fund's slice. */
export type Slice = PortfolioHolding & { share: number; sliceValue: number };

export type Portfolio = {
  /** Every Holding's value, including Funds not yet split. */
  total: number;
  classes: { assetClass: AssetClass; value: number; slices: Slice[] }[];
  /** Funds with no confirmed Look-through allocation yet. */
  unsplit: PortfolioHolding[];
  unsplitValue: number;
};

/** Groups Holdings by Asset class. Pure, for testing. */
export function groupPortfolio(
  list: (PortfolioHolding & { isCashEquivalent: boolean | null })[],
  allocations: Map<string, Allocation>,
): Portfolio {
  const classes = ASSET_CLASSES.map((assetClass) => ({ assetClass, value: 0, slices: [] as Slice[] }));
  const add = (c: AssetClass, h: PortfolioHolding, share: number) => {
    const entry = classes.find((x) => x.assetClass === c)!;
    entry.slices.push({ ...h, share, sliceValue: h.value * share });
    entry.value += h.value * share;
  };
  const unsplit: PortfolioHolding[] = [];
  for (const { isCashEquivalent, ...h } of list) {
    if (!isFund(h.type)) add(assetClassOf({ type: h.type, sector: h.sector, isCashEquivalent }), h, 1);
    else {
      const a = allocations.get(h.securityId);
      if (!a) unsplit.push(h);
      else for (const c of ASSET_CLASSES) if (a[c]) add(c, h, a[c]);
    }
  }
  for (const c of classes) c.slices.sort((a, b) => b.sliceValue - a.sliceValue);
  unsplit.sort((a, b) => b.value - a.value);
  const unsplitValue = unsplit.reduce((t, h) => t + h.value, 0);
  return { total: classes.reduce((t, c) => t + c.value, 0) + unsplitValue, classes, unsplit, unsplitValue };
}

/** Every current Holding in one Plaid environment, by Asset class. */
export type AccountAwaitingHoldings = { id: string; name: string; subtype: string | null; institution: string; currentBalance: number | null };

/**
 * Investment Accounts with no current Holdings, such as a new Connection's while Plaid is still
 * preparing its investment data. They aren't in the Portfolio, so the Investments tab lists
 * them on their own rather than leave them out of sight.
 */
export async function accountsAwaitingHoldings(db: Db, env: string): Promise<AccountAwaitingHoldings[]> {
  const rows = await db
    .select({ id: accounts.id, name: accounts.name, subtype: accounts.subtype, institution: connections.institutionName, currentBalance: accounts.currentBalance })
    .from(accounts)
    .innerJoin(connections, eq(connections.id, accounts.connectionId))
    .where(
      and(
        eq(connections.plaidEnv, env),
        isNull(connections.removedAt),
        sql`(${connections.kind} = 'investment' or ${accounts.type} in ('investment', 'brokerage'))`,
        sql`not exists (select 1 from ${holdings} where ${holdings.accountId} = ${accounts.id} and ${holdings.removedAt} is null)`,
      ),
    )
    .orderBy(connections.institutionName, accounts.name);
  return rows.map((r) => ({ ...r, currentBalance: r.currentBalance === null ? null : Number(r.currentBalance) }));
}

export async function loadPortfolio(db: Db, env: string, allocations = new Map<string, Allocation>()): Promise<Portfolio> {
  const rows = await db
    .select({
      accountId: holdings.accountId,
      account: accounts.name,
      institution: connections.institutionName,
      securityId: holdings.securityId,
      ticker: securities.tickerSymbol,
      name: securities.name,
      type: securities.type,
      sector: securities.sector,
      isCashEquivalent: securities.isCashEquivalent,
      quantity: holdings.quantity,
      price: sql<string | null>`coalesce(${holdings.institutionPrice}, ${securities.closePrice})`,
      value: holdings.institutionValue,
    })
    .from(holdings)
    .innerJoin(securities, eq(securities.id, holdings.securityId))
    .innerJoin(accounts, eq(accounts.id, holdings.accountId))
    .innerJoin(connections, eq(connections.id, holdings.connectionId))
    .where(and(eq(connections.plaidEnv, env), isNull(connections.removedAt), isNull(holdings.removedAt)));
  const num = (v: string | null) => (v === null ? null : Number(v));
  return groupPortfolio(
    rows.map((r) => ({ ...r, quantity: num(r.quantity), price: num(r.price), value: Number(r.value ?? 0) })),
    allocations,
  );
}
