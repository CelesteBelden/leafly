/**
 * Turns Account Balances into the dashboard's totals. Plaid reports a credit card's or loan's
 * Current balance as the amount owed (positive), so those count as liabilities.
 */
export type BalanceInput = { type: string; currentBalance: string | null };

export type BalanceSummary = {
  cash: number;
  investments: number;
  otherAssets: number;
  creditCards: number;
  loans: number;
  assets: number;
  liabilities: number;
  /** Total assets minus total liabilities (see GLOSSARY.md). */
  netWorth: number;
};

export function summarizeBalances(list: BalanceInput[]): BalanceSummary {
  const s = { cash: 0, investments: 0, otherAssets: 0, creditCards: 0, loans: 0 };
  for (const a of list) {
    const v = a.currentBalance === null ? 0 : Number(a.currentBalance);
    if (!Number.isFinite(v)) continue;
    if (a.type === "depository") s.cash += v;
    else if (a.type === "investment" || a.type === "brokerage") s.investments += v;
    else if (a.type === "credit") s.creditCards += v;
    else if (a.type === "loan") s.loans += v;
    else s.otherAssets += v;
  }
  const assets = s.cash + s.investments + s.otherAssets;
  const liabilities = s.creditCards + s.loans;
  return { ...s, assets, liabilities, netWorth: assets - liabilities };
}

/** Whether an Account type is a liability (money owed), for labelling. */
export const isLiability = (type: string) => type === "credit" || type === "loan";

/** Money for stat tiles: exact below $100K, compact above ($412K, $4.2M). */
export function formatMoneyTile(n: number, currency = "USD"): string {
  const compact = Math.abs(n) >= 100_000;
  return n.toLocaleString("en-US", {
    style: "currency",
    currency,
    notation: compact ? "compact" : "standard",
    maximumFractionDigits: compact ? 1 : 0,
  });
}

/** Money in tables: always exact to the cent. */
export function formatMoney(v: string | number | null, currency: string | null = "USD"): string {
  if (v === null) return "—";
  return Number(v).toLocaleString("en-US", { style: "currency", currency: currency ?? "USD" });
}
