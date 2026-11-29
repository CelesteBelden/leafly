import { expect, test } from "vitest";
import { lookupTerm } from "./glossary";
import { groupPortfolio } from "./portfolio";
import { applyStrategy, STRATEGIES } from "./strategies";

test("every Strategy adds up to 100% and names glossary terms, so each links to Lessons", () => {
  for (const s of STRATEGIES) {
    expect(Object.values(s.allocation).reduce((t, v) => t + v!, 0)).toBeCloseTo(1);
    for (const t of [s.name, ...s.lessons]) expect(() => lookupTerm(t)).not.toThrow();
  }
});

test("a Strategy's moves bring the split Portfolio to its allocation, leaving Funds not yet split out", () => {
  const h = (securityId: string, type: string, value: number) => ({
    accountId: "a", account: "401k", institution: "F", securityId, ticker: null, name: securityId, type, sector: null, quantity: 1, price: value, value, isCashEquivalent: null,
  });
  const p = groupPortfolio([h("s", "equity", 700), h("c", "cash", 300), h("fund", "etf", 5000)], new Map());
  const sixtyForty = STRATEGIES.find((s) => s.name === "60/40 portfolio")!;
  const { moves, moved } = applyStrategy(p, sixtyForty);
  expect(moves.map((m) => [m.assetClass, m.now, Math.round(m.target), Math.round(m.move)])).toEqual([
    ["Stocks", 700, 600, -100],
    ["Bonds", 0, 400, 400],
    ["Cash", 300, 0, -300],
  ]);
  expect(Math.round(moved)).toBe(400);
});
