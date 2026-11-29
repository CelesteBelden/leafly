import { expect, test } from "vitest";
import { concentration, fundCosts } from "./costs";
import type { Fund } from "./fund-facts";
import { drift, type Limits } from "./ips";
import { groupPortfolio } from "./portfolio";

const limits: Limits = { maxExpenseRatio: 0.002, maxSecurity: 0.1, maxSector: 0.25 };
const fund = (securityId: string, value: number, expenseRatio: string | null, confirmed = true, broadIndex = false): Fund => ({
  securityId, ticker: securityId.toUpperCase(), name: securityId, type: "etf", value,
  facts: { securityId, allocation: { Stocks: 1 }, expenseRatio, broadIndex, sources: [], asOf: null, note: null, source: "owner", updatedAt: new Date(), confirmedAt: confirmed ? new Date() : null },
});

test("Expense ratios: yearly cost, weighted across the Portfolio, flagged above the limit, unconfirmed left out", () => {
  const c = fundCosts([fund("vti", 6000, "0.03"), fund("active", 2000, "0.90"), fund("new", 1000, "0.50", false)], 10_000, limits);
  const cents = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);
  expect(c.funds.map((f) => [f.securityId, cents(f.yearlyCost), f.overLimit])).toEqual([["vti", 1.8, false], ["active", 18, true], ["new", null, false]]);
  expect(c.yearlyCost).toBeCloseTo(19.8);
  expect(c.weighted).toBeCloseTo(0.00198);
  expect(c.unknown).toBe(1);
  expect(fundCosts([fund("active", 2000, "0.90")], 2000, null).funds[0].overLimit).toBe(false);
});

test("Concentration risk: one Security, a sector and an Asset class above their limits; broad index Funds exempt", () => {
  const h = (securityId: string, type: string, value: number, sector: string | null = null, accountId = "a") => ({
    accountId, account: "401k", institution: "F", securityId, ticker: securityId.toUpperCase(), name: securityId, type, sector, quantity: 1, price: value, value, isCashEquivalent: null,
  });
  const p = groupPortfolio(
    [h("sbsi", "equity", 300, "Finance"), h("sbsi", "equity", 100, "Finance", "b"), h("aapl", "equity", 50, "Technology"), h("vti", "etf", 500), h("cash", "cash", 50)],
    new Map([["vti", { Stocks: 1 }]]),
  );
  const targets = [{ assetClass: "Stocks" as const, target: 0.8, allowedDrift: 0.05 }, { assetClass: "Cash" as const, target: 0.2, allowedDrift: 0.05 }];
  const c = concentration(p, drift(p, targets), limits, new Set(["vti"]));
  expect(c.securities.map((s) => [s.securityId, s.share, s.exempt, s.overLimit])).toEqual([
    ["vti", 0.5, "Broad index Fund", false],
    ["sbsi", 0.4, null, true],
    ["aapl", 0.05, null, false],
    ["cash", 0.05, "Cash", false],
  ]);
  expect(c.sectors).toEqual([{ sector: "Finance", value: 400, share: 0.4, overLimit: true }, { sector: "Technology", value: 50, share: 0.05, overLimit: false }]);
  expect(c.assetClasses.map((a) => [a.assetClass, a.share.toFixed(2), a.ceiling.toFixed(2)])).toEqual([["Stocks", "0.95", "0.85"]]);
});
