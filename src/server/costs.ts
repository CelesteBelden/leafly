import type { AssetClass } from "./asset-classes";
import type { Fund } from "./fund-facts";
import type { DriftRow, Limits } from "./ips";
import type { Portfolio, PortfolioHolding } from "./portfolio";

/**
 * Expense ratios and Concentration risk, checked against the IPS's Limits. Only confirmed
 * fund facts count (docs/adr/0008), like Look-through allocations.
 */

export type FundCost = {
  securityId: string;
  ticker: string | null;
  name: string | null;
  value: number;
  /** A fraction: 0.0003 for 0.03%. Null until a confirmed Expense ratio exists. */
  expenseRatio: number | null;
  yearlyCost: number | null;
  overLimit: boolean;
};

export type Costs = {
  funds: FundCost[];
  /** What the Funds with a known Expense ratio cost each year, in dollars. */
  yearlyCost: number;
  /** The yearly cost as a share of the whole Portfolio (Securities that aren't Funds cost nothing). */
  weighted: number;
  /** Funds with no confirmed Expense ratio, left out of the totals. */
  unknown: number;
};

export function fundCosts(funds: Fund[], portfolioValue: number, limits: Limits | null): Costs {
  const list = funds.map((f) => {
    const confirmed = f.facts?.confirmedAt && f.facts.expenseRatio !== null;
    const expenseRatio = confirmed ? Number(f.facts!.expenseRatio) / 100 : null;
    const max = limits?.maxExpenseRatio ?? null;
    return {
      securityId: f.securityId,
      ticker: f.ticker,
      name: f.name,
      value: f.value,
      expenseRatio,
      yearlyCost: expenseRatio === null ? null : f.value * expenseRatio,
      overLimit: expenseRatio !== null && max !== null && expenseRatio > max + 1e-12,
    };
  });
  const yearlyCost = list.reduce((t, f) => t + (f.yearlyCost ?? 0), 0);
  return { funds: list, yearlyCost, weighted: portfolioValue ? yearlyCost / portfolioValue : 0, unknown: list.filter((f) => f.expenseRatio === null).length };
}

export type Concentration = {
  /** Every Security by its share of the Portfolio, largest first. */
  /** `exempt` says why a Security is outside the single-Security limit: a broad index Fund, or cash. */
  securities: { securityId: string; ticker: string | null; name: string | null; value: number; share: number; exempt: string | null; overLimit: boolean }[];
  /** Sectors of Securities that aren't Funds (Plaid gives none for Funds), largest first. */
  sectors: { sector: string; value: number; share: number; overLimit: boolean }[];
  /** Asset classes above their Target plus allowed drift. */
  assetClasses: { assetClass: AssetClass; share: number; ceiling: number }[];
};

/** Concentration risk: Securities, sectors and Asset classes above the IPS's limits. */
export function concentration(p: Portfolio, drift: DriftRow[], limits: Limits | null, broadIndex: Set<string>): Concentration {
  // A split Fund appears once per Asset class; count each Holding once.
  const holdings = new Map<string, PortfolioHolding>();
  for (const h of [...p.classes.flatMap((c) => c.slices), ...p.unsplit]) holdings.set(`${h.accountId}|${h.securityId}`, h);
  const bySecurity = new Map<string, Concentration["securities"][number]>();
  const bySector = new Map<string, number>();
  for (const h of holdings.values()) {
    const exempt = broadIndex.has(h.securityId) ? "Broad index Fund" : h.type === "cash" ? "Cash" : null;
    const s = bySecurity.get(h.securityId) ?? { securityId: h.securityId, ticker: h.ticker, name: h.name, value: 0, share: 0, exempt, overLimit: false };
    bySecurity.set(h.securityId, s);
    s.value += h.value;
    if (h.sector) bySector.set(h.sector, (bySector.get(h.sector) ?? 0) + h.value);
  }
  const share = (v: number) => (p.total ? v / p.total : 0);
  const over = (v: number, max: number | null | undefined) => max != null && v > max + 1e-12;
  const securities = [...bySecurity.values()]
    .map((s) => ({ ...s, share: share(s.value), overLimit: !s.exempt && over(share(s.value), limits?.maxSecurity) }))
    .sort((a, b) => b.value - a.value);
  const sectors = [...bySector]
    .map(([sector, value]) => ({ sector, value, share: share(value), overLimit: over(share(value), limits?.maxSector) }))
    .sort((a, b) => b.value - a.value);
  const assetClasses = drift
    .filter((r) => r.allowedDrift !== null && r.current > r.target + r.allowedDrift + 1e-9)
    .map((r) => ({ assetClass: r.assetClass, share: r.current, ceiling: r.target + r.allowedDrift! }));
  return { securities, sectors, assetClasses };
}
