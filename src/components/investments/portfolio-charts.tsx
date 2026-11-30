import { BubbleChart } from "@/components/charts/bubble-chart";
import { DonutChart, type Slice } from "@/components/charts/donut-chart";
import { ASSET_CLASSES, assetClassSlug, type Portfolio } from "@/server/portfolio";

/** Asset classes in palette order, so each keeps its colour wherever it appears. */
const CLASS_COLORS = ["var(--viz-series)", "var(--viz-2)", "var(--viz-3)", "var(--viz-4)", "var(--viz-5)", "var(--viz-6)"];

/** Asset allocation as a donut; with `links`, each Asset class in the legend opens its view. */
export function AllocationDonut({ p, links = false }: { p: Portfolio; links?: boolean }) {
  const slices: Slice[] = [
    ...p.classes.map((c) => ({
      name: c.assetClass as string,
      value: c.value,
      color: CLASS_COLORS[ASSET_CLASSES.indexOf(c.assetClass)],
      href: links ? `/investments?view=${assetClassSlug(c.assetClass)}` : undefined,
    })),
    { name: "Funds not yet split", value: p.unsplitValue, color: "var(--viz-other)" },
  ].filter((x) => x.value > 0);
  if (!slices.length) return <p className="text-sm text-zinc-600 dark:text-zinc-400">No Holdings yet.</p>;
  return <DonutChart slices={slices} total={p.total} label="Portfolio" />;
}

/** Each Holding once, at its full value however its Fund is split, as bubbles. */
export function HoldingBubbles({ p, height }: { p: Portfolio; height?: number }) {
  const holdings = new Map<string, { name: string; value: number }>();
  for (const h of [...p.classes.flatMap((c) => c.slices), ...p.unsplit]) {
    holdings.set(`${h.accountId}:${h.securityId}`, { name: h.ticker ?? h.name ?? "Unnamed Security", value: h.value });
  }
  if (!holdings.size) return <p className="text-sm text-zinc-600 dark:text-zinc-400">No Holdings yet.</p>;
  return <BubbleChart parts={[...holdings.values()]} label="Holding" height={height} />;
}
