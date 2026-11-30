import { BubbleChart } from "@/components/charts/bubble-chart";
import { SankeyChart } from "@/components/charts/sankey-chart";
import { Term } from "@/components/glossary/term";
import { monthLabel, monthRange, type MonthSummary } from "@/server/spending";

/**
 * A month's money in and out as a Sankey: income by Category flows through the month to each
 * spending Category, plus what was kept, or, when spending ran past income, what came from savings.
 */
export function MonthFlow({ month, height }: { month: MonthSummary; height?: number }) {
  if (month.income <= 0 && month.spending <= 0) return <p className="text-sm text-zinc-600 dark:text-zinc-400">No money in or out this month.</p>;
  return (
    <>
      <p className="-mt-2 text-sm text-zinc-500">
        Income by <Term name="Category" /> on the left, spending on the right.
        {month.cashFlow < 0 ? " Spending ran past income, so the rest came from savings." : ""}
      </p>
      <SankeyChart
        sources={[
          ...month.incomeSources.map((c) => ({ name: c.category, value: c.amount })),
          ...(month.cashFlow < 0 ? [{ name: "From savings", value: -month.cashFlow }] : []),
        ]}
        uses={[
          ...month.categories.map((c) => ({ name: c.category, value: c.amount })),
          ...(month.cashFlow > 0 ? [{ name: "Kept", value: month.cashFlow }] : []),
        ]}
        middle={monthLabel(month.month)}
        colors={{ Kept: "var(--viz-3)", "From savings": "var(--viz-other)" }}
        height={height}
      />
    </>
  );
}

/** A month's spending as bubbles, one per Category; each opens that Category's Transactions. */
export function CategoryBubbles({ month, height }: { month: MonthSummary; height?: number }) {
  if (month.categories.length === 0) return <p className="text-sm text-zinc-600 dark:text-zinc-400">No spending this month.</p>;
  const range = monthRange(month.month);
  return (
    <BubbleChart
      parts={month.categories.map((c) => ({
        name: c.category,
        value: c.amount,
        href: `/transactions?category=${encodeURIComponent(c.category)}&from=${range.from}&to=${range.to}`,
      }))}
      label="Category"
      height={height}
    />
  );
}
