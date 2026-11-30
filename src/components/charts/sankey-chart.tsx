"use client";

import { useId, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { colorOf, dollars, money, share, svgId, TOOLTIP } from "./format";
import { largestParts, type Part } from "./pack";
import { layoutSankey } from "./sankey";

const NODE = 10;
const CHAR = 6.6;
const cut = (s: string, room: number) => {
  const n = Math.floor(room / CHAR);
  return s.length <= n ? s : `${s.slice(0, Math.max(n - 1, 1))}…`;
};

/**
 * Money in, to money out: each source flows into the middle (`total`), which splits into each
 * use. Bands are as thick as their amount and wear the colour of the part they belong to
 * (colorOf, or `colors` for parts such as "Kept"). Hovering a band shows its amount; nodes too thin to
 * label rely on that and on the table view.
 */
export function SankeyChart({
  sources,
  uses,
  middle,
  colors = {},
  height = 320,
}: {
  sources: Part[];
  uses: Part[];
  /** The middle node's label, such as "November 2026". */
  middle: string;
  colors?: Record<string, string>;
  height?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const uid = svgId(useId());
  const [active, setActive] = useState<{ name: string; value: number; x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const left = largestParts(sources, 5);
  const right = largestParts(uses, 8);
  const total = right.reduce((t, p) => t + p.value, 0);
  const top = 22; // room for the middle node's label
  const s = layoutSankey(left, right, height - top);
  const label = Math.min(170, width * 0.3);
  const xL = label;
  const xM = width / 2 - NODE / 2;
  const xR = width - label - NODE;
  const fill = (name: string) => colors[name] ?? colorOf(name);
  const band = (xa: number, xb: number, y0: number, y1: number, w: number) => {
    const c = (xa + xb) / 2;
    return `M${xa},${y0}C${c},${y0} ${c},${y1} ${xb},${y1}L${xb},${y1 + w}C${c},${y1 + w} ${c},${y0 + w} ${xa},${y0 + w}Z`;
  };
  const hover = (name: string, value: number) => (e: PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    setActive({ name, value, x: e.clientX - r.left, y: e.clientY - r.top });
  };

  return (
    <div className="flex flex-col gap-2">
      <div ref={ref} className="relative" style={{ height }} onPointerLeave={() => setActive(null)}>
        {width > 0 && (
          <svg width={width} height={height} role="img" aria-label={`${middle}: ${money(total)} in and out. Every amount is in the table below.`}>
            <g transform={`translate(0 ${top})`}>
              {s.links.map((l, i) => {
                const name = l.out ? l.to : l.from;
                const xa = l.out ? xM + NODE : xL + NODE;
                const xb = l.out ? xR : xM;
                const on = active?.name === name;
                const id = `${uid}-${l.out ? "o" : "i"}${i}`;
                return (
                  <g key={`${l.out}-${name}`}>
                    {/* Nearly as strong as the node it leaves, fading out toward the next section. */}
                    <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={xa} x2={xb} y1={0} y2={0}>
                      <stop offset="0%" style={{ stopColor: fill(name), stopOpacity: 0.85 }} />
                      <stop offset="100%" style={{ stopColor: fill(name), stopOpacity: 0.08 }} />
                    </linearGradient>
                    <path
                      d={band(xa, xb, l.y0, l.y1, Math.max(l.w, 1))}
                      fill={`url(#${id})`}
                      fillOpacity={on ? 1 : 0.75}
                      className="transition-[fill-opacity]"
                      onPointerMove={hover(name, l.value)}
                    />
                  </g>
                );
              })}
              {[
                ...s.left.map((n) => ({ n, x: xL, out: false })),
                ...s.right.map((n) => ({ n, x: xR, out: true })),
              ].map(({ n, x, out }) => (
                <g key={`${out}-${n.name}`} onPointerMove={hover(n.name, n.value)}>
                  <rect x={x} y={n.y} width={NODE} height={Math.max(n.h, 1)} rx={2} fill={fill(n.name)} />
                  {n.h + 6 >= 13 && (
                    <text
                      x={out ? x + NODE + 6 : x - 6}
                      y={n.y + n.h / 2}
                      dominantBaseline="middle"
                      textAnchor={out ? "start" : "end"}
                      className="fill-foreground text-[11px]"
                    >
                      {cut(n.name, label - 70)} <tspan className="fill-zinc-500 tabular-nums">{dollars(n.value)}</tspan>
                    </text>
                  )}
                </g>
              ))}
              <rect x={xM} y={s.mid.y} width={NODE} height={s.mid.h} rx={2} className="fill-zinc-400 dark:fill-zinc-500" />
              <text x={xM + NODE / 2} y={s.mid.y - 8} textAnchor="middle" className="fill-foreground text-[11px] font-medium">
                {middle} <tspan className="fill-zinc-500 font-normal tabular-nums">{dollars(total)}</tspan>
              </text>
            </g>
          </svg>
        )}
        {active && (
          <div role="status" className={TOOLTIP} style={{ left: active.x + 12, top: active.y + 12 }}>
            <span className="block font-medium text-zinc-900 dark:text-zinc-50">{active.name}</span>
            <span className="tabular-nums">
              {money(active.value)} · {share(active.value, total)}
            </span>
          </div>
        )}
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-zinc-600 underline dark:text-zinc-400">Show as a table</summary>
        <div className="mt-2 grid gap-6 sm:grid-cols-2">
          {[
            { title: "In", parts: largestParts(sources, Infinity) },
            { title: "Out", parts: largestParts(uses, Infinity) },
          ].map((t) => (
            <table key={t.title} className="w-full text-left">
              <thead className="text-zinc-500">
                <tr>
                  <th className="py-1 pr-4 font-medium">{t.title}</th>
                  <th className="py-1 pr-4 text-right font-medium">Amount</th>
                  <th className="py-1 text-right font-medium">Share</th>
                </tr>
              </thead>
              <tbody>
                {t.parts.map((p) => (
                  <tr key={p.name} className="border-t border-zinc-100 tabular-nums dark:border-zinc-800">
                    <td className="py-1 pr-4">{p.name}</td>
                    <td className="py-1 pr-4 text-right">{money(p.value)}</td>
                    <td className="py-1 text-right">{share(p.value, total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
        </div>
      </details>
    </div>
  );
}
