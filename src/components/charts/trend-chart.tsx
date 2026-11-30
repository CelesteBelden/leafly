"use client";

import { useId, useState, type KeyboardEvent, type PointerEvent } from "react";
import { day, money, svgId, TOOLTIP } from "./format";
import { axisMoney, niceScale } from "./scale";

export type TrendPoint = { date: string; value: number };

/**
 * One series over time: a 2px line over a 10% wash, from a zero baseline. Crosshair tooltip on
 * hover; arrow keys move it when the chart has focus. The table view lists every day.
 */
export function TrendChart({ points, name, color }: { points: TrendPoint[]; name: string; color: string }) {
  const [active, setActive] = useState<number | null>(null);
  const uid = svgId(useId());
  const n = points.length;
  const { lo, hi, ticks } = niceScale(Math.min(...points.map((p) => p.value)), Math.max(...points.map((p) => p.value)), 3);
  const largest = Math.max(Math.abs(lo), Math.abs(hi));
  const x = (i: number) => (n === 1 ? 50 : (i / (n - 1)) * 100);
  const y = (v: number) => ((hi - v) / (hi - lo)) * 100;
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i) * 10},${y(p.value)}`).join("");
  const area = `${line}L1000,${y(0)}L0,${y(0)}Z`;
  const labelIdx = [...new Set([0, 1, 2].map((k) => Math.round((k * (n - 1)) / 2)))];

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
    <div className="flex flex-col gap-2">
      <div className="flex pt-2 text-xs text-zinc-500 dark:text-zinc-400">
        <div className="relative h-40 w-14 shrink-0" aria-hidden>
          {ticks.map((t) => (
            <span key={t} className="absolute right-2 -translate-y-1/2 tabular-nums" style={{ top: `${y(t)}%` }}>
              {axisMoney(t, largest)}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div
            className="relative h-40 cursor-crosshair outline-offset-4"
            tabIndex={0}
            role="group"
            aria-label={`${name} over time. Use the arrow keys to move between days; every value is also in the table below.`}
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
              {/* Strongest just under the line, fading down to the baseline. */}
              <linearGradient id={uid} x1={0} x2={0} y1={0} y2={1}>
                <stop offset="0%" style={{ stopColor: color, stopOpacity: 0.45 }} />
                <stop offset="100%" style={{ stopColor: color, stopOpacity: 0 }} />
              </linearGradient>
              <path d={area} fill={`url(#${uid})`} />
              <path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </svg>
            {p && active !== null && (
              <>
                <div aria-hidden className="absolute inset-y-0 w-px bg-viz-axis" style={{ left: `${x(active)}%` }} />
                <div
                  aria-hidden
                  className="absolute size-2.5 -translate-1/2 rounded-full ring-2 ring-background"
                  style={{ left: `${x(active)}%`, top: `${y(p.value)}%`, background: color }}
                />
                <div
                  role="status"
                  className={`${TOOLTIP} top-0`}
                  style={active < n / 2 ? { left: `calc(${x(active)}% + 12px)` } : { right: `calc(${100 - x(active)}% + 12px)` }}
                >
                  <span className="block text-zinc-500">{day(p.date, true)}</span>
                  <span className="block text-sm font-semibold text-zinc-900 tabular-nums dark:text-zinc-50">
                    {money(p.value)} <span className="font-normal text-zinc-500">{name}</span>
                  </span>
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
      <details className="text-sm">
        <summary className="cursor-pointer text-zinc-600 underline dark:text-zinc-400">Show as a table</summary>
        <div className="mt-2 max-h-64 overflow-auto">
          <table className="w-full text-left">
            <thead className="text-zinc-500">
              <tr>
                <th className="py-1 pr-4 font-medium">Date</th>
                <th className="py-1 text-right font-medium">{name}</th>
              </tr>
            </thead>
            <tbody>
              {[...points].reverse().map((q) => (
                <tr key={q.date} className="border-t border-zinc-100 tabular-nums dark:border-zinc-800">
                  <td className="py-1 pr-4">{day(q.date, true)}</td>
                  <td className="py-1 text-right">{money(q.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
