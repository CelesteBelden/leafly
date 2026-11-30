"use client";

import { useId, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { NetWorthPoint } from "@/server/net-worth";
import { NET_WORTH_SERIES, type NetWorthKey as Key } from "./net-worth-series";
import { svgId } from "./format";
import { axisMoney, niceScale } from "./scale";

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const day = (d: string, year = false) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });

/**
 * Net worth over time: each Account type as a stacked band (assets above zero, what's owed
 * below), with Net worth as a line. Crosshair tooltip on hover; arrow keys move it when the
 * chart has focus. The page's table view carries every value, so the tooltip never gates one.
 */
export function NetWorthChart({ points }: { points: NetWorthPoint[] }) {
  const [active, setActive] = useState<number | null>(null);
  const uid = svgId(useId());
  const series = NET_WORTH_SERIES.filter((s) => points.some((p) => p[s.key] !== 0));
  const n = points.length;

  // Each type's band [from, to] per day, stacked outward from zero.
  const bands = points.map((p) => {
    let up = 0;
    let down = 0;
    const b = {} as Record<Key, [number, number]>;
    for (const s of series) {
      const v = p[s.key];
      if (s.owed) b[s.key] = [-down, -(down += v)];
      else b[s.key] = [up, (up += v)];
    }
    return { b, up, down };
  });
  const { lo, hi, ticks } = niceScale(
    Math.min(...bands.map((x) => -x.down), ...points.map((p) => p.netWorth)),
    Math.max(...bands.map((x) => x.up), ...points.map((p) => p.netWorth)),
  );
  const largest = Math.max(Math.abs(lo), Math.abs(hi));
  const x = (i: number) => (n === 1 ? 50 : (i / (n - 1)) * 100); // percent across
  const y = (v: number) => ((hi - v) / (hi - lo)) * 100; // percent down
  const line = (v: (i: number) => number) => points.map((_, i) => `${i ? "L" : "M"}${x(i) * 10},${y(v(i))}`).join("");
  const area = (k: Key) =>
    `${line((i) => bands[i].b[k][1])}${points.map((_, i) => `L${x(n - 1 - i) * 10},${y(bands[n - 1 - i].b[k][0])}`).join("")}Z`;
  const labelIdx = [...new Set([0, 1, 2, 3, 4].map((k) => Math.round((k * (n - 1)) / 4)))];

  const pick = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setActive(Math.min(n - 1, Math.max(0, Math.round(((e.clientX - r.left) / r.width) * (n - 1)))));
  };
  const keys = (e: KeyboardEvent) => {
    const i = active ?? n - 1;
    const next = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: n - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    setActive(Math.min(n - 1, Math.max(0, next)));
  };
  const p = active === null ? null : points[active];

  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-600 dark:text-zinc-400" aria-label="Legend">
        <li className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded bg-foreground" aria-hidden /> Net worth
        </li>
        {series.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-xs" style={{ background: s.color }} aria-hidden />
            {s.name}
            {s.owed ? " (owed)" : ""}
          </li>
        ))}
      </ul>
      <div className="flex pt-2 text-xs text-zinc-500 dark:text-zinc-400">
        <div className="relative h-56 w-14 shrink-0" aria-hidden>
          {ticks.map((t) => (
            <span key={t} className="absolute right-2 -translate-y-1/2 tabular-nums" style={{ top: `${y(t)}%` }}>
              {axisMoney(t, largest)}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div
            className="relative h-56 cursor-crosshair outline-offset-4"
            tabIndex={0}
            role="group"
            aria-label="Net worth over time. Use the arrow keys to move between days; every value is also in the table below."
            onPointerMove={pick}
            onPointerLeave={() => setActive(null)}
            onKeyDown={keys}
            onFocus={() => setActive((a) => a ?? n - 1)}
            onBlur={() => setActive(null)}
          >
            {ticks.map((t) => (
              <div key={t} aria-hidden className={`absolute inset-x-0 h-px ${t === 0 ? "bg-viz-axis" : "bg-viz-grid"}`} style={{ top: `${y(t)}%` }} />
            ))}
            <svg viewBox="0 0 1000 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden>
              {series.map((s) => (
                <g key={s.key}>
                  {/* Fades away from its outer edge: down for assets, up toward zero for what is owed. */}
                  <linearGradient id={`${uid}-${s.key}`} x1={0} x2={0} y1={s.owed ? 1 : 0} y2={s.owed ? 0 : 1}>
                    <stop offset="0%" style={{ stopColor: s.color, stopOpacity: 0.4 }} />
                    <stop offset="100%" style={{ stopColor: s.color, stopOpacity: 0.02 }} />
                  </linearGradient>
                  <path d={area(s.key)} fill={`url(#${uid}-${s.key})`} />
                  <path
                    d={line((i) => bands[i].b[s.key][1])}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={2}
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </g>
              ))}
              <path
                d={line((i) => points[i].netWorth)}
                fill="none"
                stroke="var(--foreground)"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            {p && active !== null && (
              <>
                <div aria-hidden className="absolute inset-y-0 w-px bg-viz-axis" style={{ left: `${x(active)}%` }} />
                <div
                  className="absolute size-2.5 -translate-1/2 rounded-full bg-foreground ring-2 ring-background"
                  style={{ left: `${x(active)}%`, top: `${y(p.netWorth)}%` }}
                  aria-hidden
                />
                <div
                  role="status"
                  className="pointer-events-none absolute top-0 z-10 rounded-md border border-zinc-200 bg-white px-3 py-2 whitespace-nowrap shadow-sm dark:border-zinc-700 dark:bg-zinc-900"
                  style={active < n / 2 ? { left: `calc(${x(active)}% + 12px)` } : { right: `calc(${100 - x(active)}% + 12px)` }}
                >
                  <span className="block text-zinc-500">{day(p.date, true)}</span>
                  <span className="block text-sm font-semibold text-zinc-900 tabular-nums dark:text-zinc-50">
                    {money(p.netWorth)} <span className="font-normal text-zinc-500">Net worth</span>
                  </span>
                  {series.map((s) => (
                    <span key={s.key} className="flex items-center gap-1.5 tabular-nums">
                      <span className="h-0.5 w-3 rounded" style={{ background: s.color }} aria-hidden />
                      <span className="text-zinc-900 dark:text-zinc-100">{money(p[s.key])}</span>
                      {s.name}
                      {s.owed ? " owed" : ""}
                    </span>
                  ))}
                </div>
              </>
            )}
          </div>
          <div className="relative h-5 pt-1" aria-hidden>
            {labelIdx.map((i) => (
              <span
                key={i}
                className="absolute whitespace-nowrap"
                style={i === 0 ? { left: 0 } : i === n - 1 ? { right: 0 } : { left: `${x(i)}%`, transform: "translateX(-50%)" }}
              >
                {day(points[i].date)}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
