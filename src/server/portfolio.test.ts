import { expect, test } from "vitest";
import { assetClassOf, groupPortfolio, type Allocation } from "./portfolio";

const h = (securityId: string, type: string, value: number, more: { sector?: string; isCashEquivalent?: boolean } = {}) => ({
  accountId: "acc",
  account: "401k",
  institution: "Fidelity",
  securityId,
  ticker: null,
  name: securityId,
  type,
  quantity: 1,
  price: value,
  value,
  sector: more.sector ?? null,
  isCashEquivalent: more.isCashEquivalent ?? null,
});

test("Securities that aren't Funds are placed by Plaid's type", () => {
  const c = (type: string, sector: string | null = null, cashEquivalent: boolean | null = null) =>
    assetClassOf({ type, sector, isCashEquivalent: cashEquivalent });
  expect(
    [c("equity"), c("equity", "Real Estate"), c("fixed income"), c("cash"), c("cryptocurrency"), c("derivative"), c("other", null, true), c("cryptocurrency", null, true)],
  ).toEqual(["Stocks", "Real estate", "Bonds", "Cash", "Crypto", "Other", "Cash", "Crypto"]);
});

test("Funds split by their Look-through allocation, or wait unsplit, never guessed", () => {
  const allocations = new Map<string, Allocation>([["tdf", { Stocks: 0.9, Bonds: 0.1 }]]);
  const p = groupPortfolio([h("aapl", "equity", 100), h("tdf", "mutual fund", 1000), h("vti", "etf", 500), h("tbill", "fixed income", 50)], allocations);
  const value = (c: string) => p.classes.find((x) => x.assetClass === c)!.value;
  expect(value("Stocks")).toBe(1000);
  expect(value("Bonds")).toBe(150);
  expect(p.classes.find((x) => x.assetClass === "Stocks")!.slices.map((s) => [s.securityId, s.sliceValue])).toEqual([
    ["tdf", 900],
    ["aapl", 100],
  ]);
  expect(p.unsplit.map((u) => u.securityId)).toEqual(["vti"]);
  expect(p.unsplitValue).toBe(500);
  expect(p.total).toBe(1650);
});
