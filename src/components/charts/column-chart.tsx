"use client";

import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { axisMoney, niceScale } from "./scale";

export type Column = {
  key: string;
  /** Under the column, such as "Nov". Shown for every few columns when there are many. */
  short: string;
  /** In the tooltip and accessible name, such as "November 2026". */
  long: string;
  value: number;
  /** Makes the column a link, such as to that month's Transactions. */
  href?: string;
};

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

/**
 * A one-series column chart in HTML (dataviz: columns ≤ 24px, 4px rounded data-end square at
 * the baseline, hairline solid grid). January is always labelled, since its label is the year. `diverging` colours columns below zero in the negative
 * pole. Each column is a link with a hover and focus tooltip; values are also in the page's
 * table view, so the tooltip never gates them.
 */
export function ColumnChart({
  columns,
  series,
  selected,
  diverging = false,
}: {
  columns: Column[];
  series: string;
  selected?: string;
  diverging?: boolean;
}) {
  const [active, setActive] = useState<number | null>(null);
  const values = columns.map((c) => c.value);
  const { lo, hi, ticks } = niceScale(Math.min(...values), Math.max(...values));
  const largest = Math.max(Math.abs(lo), Math.abs(hi));
  const pct = (v: number) => ((hi - v) / (hi - lo)) * 100; // distance from the top
  const every = Math.ceil(columns.length / 12);
  const shown = active === null ? null : columns[active];

  return (
    // pt-2 leaves room for the top tick label, which is centred on the plot's top edge.
    <div className="flex pt-2 text-xs text-zinc-500 dark:text-zinc-400">
      <div className="relative h-48 w-14 shrink-0" aria-hidden>
        {ticks.map((t) => (
          <span key={t} className="absolute right-2 -translate-y-1/2 tabular-nums" style={{ top: `${pct(t)}%` }}>
            {axisMoney(t, largest)}
          </span>
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <div className="relative h-48" onMouseLeave={() => setActive(null)}>
          {ticks.map((t) => (
            <div
              key={t}
              aria-hidden
              className={`absolute inset-x-0 h-px ${t === 0 ? "bg-viz-axis" : "bg-viz-grid"}`}
              style={{ top: `${pct(t)}%` }}
            />
          ))}
          <div className="absolute inset-0 flex">
            {columns.map((c, i) => {
              const top = pct(Math.max(c.value, 0));
              const height = Math.abs(pct(c.value) - pct(0));
              const negative = c.value < 0;
              return (
                <ColumnLink
                  key={c.key}
                  href={c.href}
                  aria-label={`${c.long}: ${series} ${money(c.value)}`}
                  aria-current={c.key === selected ? "date" : undefined}
                  onMouseEnter={() => setActive(i)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  className="group relative flex-1 outline-offset-2"
                >
                  <span
                    className={`absolute left-1/2 -translate-x-1/2 transition-[filter] group-hover:brightness-110 group-focus-visible:brightness-110 ${
                      negative && diverging ? "rounded-b-sm bg-viz-negative" : "rounded-t-sm bg-viz-series"
                    }`}
                    style={{ top: `${top}%`, height: `${height}%`, width: "min(24px, calc(100% - 2px))" }}
                  />
                </ColumnLink>
              );
            })}
          </div>
          {shown && active !== null && (
            <div
              role="status"
              className="pointer-events-none absolute -top-2 z-10 -translate-y-full rounded-md border border-zinc-200 bg-white px-2 py-1 whitespace-nowrap shadow-sm dark:border-zinc-700 dark:bg-zinc-900"
              style={
                active < columns.length / 2
                  ? { left: `${(active / columns.length) * 100}%` }
                  : { right: `${((columns.length - active - 1) / columns.length) * 100}%` }
              }
            >
              <span className="block text-sm font-semibold text-zinc-900 tabular-nums dark:text-zinc-50">{money(shown.value)}</span>
              <span>
                {series}, {shown.long}
              </span>
            </div>
          )}
        </div>
        <div className="flex pt-1" aria-hidden>
          {columns.map((c, i) => {
            const always = c.key === selected || c.key.endsWith("-01");
            return (
              // min-w-0 and overflow-visible: labels may spill into empty neighbours but never widen the page.
              <span
                key={c.key}
                className={`min-w-0 flex-1 overflow-visible text-center whitespace-nowrap ${c.key === selected ? "font-semibold text-zinc-900 dark:text-zinc-50" : ""}`}
              >
                {/* On phones only the years and the selected month fit. */}
                {always ? c.short : i % every === 0 ? <span className="hidden sm:inline">{c.short}</span> : ""}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** A link when the column has somewhere to go, else a focusable span so its tooltip still shows. */
function ColumnLink({ href, ...props }: Omit<ComponentProps<"span">, "ref"> & { href?: string }) {
  return href ? <Link href={href} scroll={false} {...props} /> : <span tabIndex={0} role="img" {...props} />;
}
