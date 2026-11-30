"use client";

import Link from "next/link";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { colorOf, dollars, money, share, svgId, TOOLTIP } from "./format";
import { fitCircles, largestParts, packCircles, type Part } from "./pack";

/** Rough width of one character at the label sizes below, for cutting names to fit. */
const CHAR = 6.6;
const cut = (s: string, room: number) => {
  const n = Math.floor(room / CHAR);
  return s.length <= n ? s : n < 4 ? "" : `${s.slice(0, n - 1)}…`;
};

/**
 * Packed bubbles: one per part, its area in proportion to its value, so the biggest parts
 * take the most room. Each wears its name's colour (colorOf), the label names it; at most
 * `max` bubbles with the rest folded into "Other". Each bubble has a hover and focus tooltip and
 * links to `href` when given; the table view lists every part, so neither gates a value.
 */
export function BubbleChart({
  parts,
  label,
  max = 20,
  height = 300,
}: {
  parts: Part[];
  /** What the bubbles are, for the accessible name and the table view's heading. */
  label: string;
  max?: number;
  height?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const uid = svgId(useId());
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const all = useMemo(() => largestParts(parts, Infinity), [parts]);
  const shown = useMemo(() => largestParts(parts, max), [parts, max]);
  const total = all.reduce((t, p) => t + p.value, 0);
  const packed = useMemo(() => packCircles(shown.map((p) => Math.sqrt(p.value))), [shown]);
  const circles = width ? fitCircles(packed, width - 4, height - 4).map((c) => ({ ...c, x: c.x + 2, y: c.y + 2 })) : [];
  const a = active === null ? null : { part: shown[active], c: circles[active] };

  return (
    <div className="flex flex-col gap-2">
      <div ref={ref} className="relative" style={{ height }}>
        {width > 0 && (
          <svg width={width} height={height} role="group" aria-label={`${label}, sized by amount`} className="overflow-visible">
            {/* Strongest at the rim, fading inward, so the label in the middle stays clear. */}
            <defs>
              {shown.map((p, i) => (
                <radialGradient key={p.name} id={`${uid}-b${i}`}>
                  <stop offset="0%" style={{ stopColor: colorOf(p.name), stopOpacity: 0.04 }} />
                  <stop offset="60%" style={{ stopColor: colorOf(p.name), stopOpacity: 0.16 }} />
                  <stop offset="100%" style={{ stopColor: colorOf(p.name), stopOpacity: 0.75 }} />
                </radialGradient>
              ))}
            </defs>
            {circles.map((c, i) => {
              const p = shown[i];
              const rr = Math.max(c.r - 1, 1); // a 2px gap between neighbours
              const name = rr >= 22 ? cut(p.name, rr * 1.7) : "";
              const bubble = (
                <g
                  key={p.name}
                  tabIndex={p.href ? undefined : 0}
                  aria-label={`${p.name}: ${money(p.value)}, ${share(p.value, total)}`}
                  onPointerEnter={() => setActive(i)}
                  onPointerLeave={() => setActive(null)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  className="outline-none"
                >
                  <circle
                    cx={c.x}
                    cy={c.y}
                    r={rr}
                    fill={`url(#${uid}-b${i})`}
                    fillOpacity={active === i ? 1 : 0.8}
                    stroke={colorOf(p.name)}
                    strokeWidth={active === i ? 2.5 : 2}
                    className="transition-[fill-opacity]"
                  />
                  {name && (
                    <text x={c.x} y={rr >= 34 ? c.y - 2 : c.y + 4} textAnchor="middle" className="pointer-events-none fill-foreground text-[11px]">
                      {name}
                    </text>
                  )}
                  {name && rr >= 34 && (
                    <text x={c.x} y={c.y + 13} textAnchor="middle" className="pointer-events-none fill-zinc-500 text-[11px] tabular-nums">
                      {dollars(p.value)}
                    </text>
                  )}
                </g>
              );
              return p.href ? (
                <Link key={p.name} href={p.href} aria-label={`${p.name}: ${money(p.value)}, ${share(p.value, total)}`} onFocus={() => setActive(i)} onBlur={() => setActive(null)}>
                  {bubble}
                </Link>
              ) : (
                bubble
              );
            })}
          </svg>
        )}
        {a && a.c && (
          <div
            role="status"
            className={TOOLTIP}
            style={{
              left: Math.min(Math.max(a.c.x, 80), width - 80),
              top: a.c.y - a.c.r - 8,
              transform: "translate(-50%, -100%)",
            }}
          >
            <span className="block font-medium text-zinc-900 dark:text-zinc-50">{a.part.name}</span>
            <span className="tabular-nums">
              {money(a.part.value)} · {share(a.part.value, total)}
            </span>
          </div>
        )}
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-zinc-600 underline dark:text-zinc-400">Show as a table</summary>
        <table className="mt-2 w-full text-left">
          <thead className="text-zinc-500">
            <tr>
              <th className="py-1 pr-4 font-medium">{label}</th>
              <th className="py-1 pr-4 text-right font-medium">Amount</th>
              <th className="py-1 text-right font-medium">Share</th>
            </tr>
          </thead>
          <tbody>
            {all.map((p) => (
              <tr key={p.name} className="border-t border-zinc-100 tabular-nums dark:border-zinc-800">
                <td className="py-1 pr-4">{p.name}</td>
                <td className="py-1 pr-4 text-right">{money(p.value)}</td>
                <td className="py-1 text-right">{share(p.value, total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
