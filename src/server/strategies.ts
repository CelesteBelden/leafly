import { ASSET_CLASSES, type Allocation, type AssetClass } from "./asset-classes";
import type { Portfolio } from "./portfolio";

/**
 * Well-known Strategies for the Strategy explorer (GLOSSARY.md). Each is shown against the
 * real Portfolio; adopting one is a Policy revision (step 5), not done here.
 */
export type Strategy = {
  /** A GLOSSARY.md term, so its name links to its Lesson. */
  name: string;
  summary: string;
  allocation: Allocation;
  /** Other glossary terms whose Lessons help understand it. */
  lessons: string[];
};

export const STRATEGIES: Strategy[] = [
  {
    name: "Three-fund portfolio",
    summary: "Three broad index Funds: US stocks, international stocks and bonds. A common split is 80% stocks and 20% bonds, shifting toward bonds with age.",
    allocation: { Stocks: 0.8, Bonds: 0.2 },
    lessons: ["Fund", "Expense ratio", "Rebalancing"],
  },
  {
    name: "60/40 portfolio",
    summary: "60% stocks for growth and 40% bonds to soften the falls, rebalanced back to that split now and then.",
    allocation: { Stocks: 0.6, Bonds: 0.4 },
    lessons: ["Asset allocation", "Rebalancing"],
  },
  {
    name: "Target-date fund",
    summary: "One Fund that does the allocating for you. About 30 years from retirement it's roughly 90% stocks and 10% bonds, moving toward bonds each year.",
    allocation: { Stocks: 0.9, Bonds: 0.1 },
    lessons: ["Fund", "Asset allocation"],
  },
  {
    name: "All-weather portfolio",
    summary: "30% stocks, 55% bonds, and 15% gold and commodities, so that inflation, deflation, booms and busts each hit only part of it.",
    allocation: { Stocks: 0.3, Bonds: 0.55, Other: 0.15 },
    lessons: ["Asset class", "Concentration risk"],
  },
  {
    name: "Dividend growth",
    summary: "All stocks, chosen from companies with a long record of raising their dividends. It's about which stocks to hold more than how to split Asset classes.",
    allocation: { Stocks: 1 },
    lessons: ["Security", "Concentration risk"],
  },
];

export type StrategyMove = { assetClass: AssetClass; now: number; target: number; move: number };

/**
 * What a Strategy would do with the Portfolio: each Asset class's value now, the value the
 * Strategy aims for, and the dollars that would move in (+) or out (−). Measured over the
 * split part of the Portfolio, since a Fund not yet split can't be placed.
 */
export function applyStrategy(p: Portfolio, s: Strategy): { moves: StrategyMove[]; moved: number } {
  const placed = p.total - p.unsplitValue;
  const moves = ASSET_CLASSES.map((c) => {
    const now = p.classes.find((x) => x.assetClass === c)!.value;
    const target = placed * (s.allocation[c] ?? 0);
    return { assetClass: c, now, target, move: target - now };
  }).filter((m) => m.now > 0 || m.target > 0);
  // Every dollar bought is a dollar sold, so the amount moved is the total bought.
  return { moves, moved: moves.reduce((t, m) => t + Math.max(m.move, 0), 0) };
}
