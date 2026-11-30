"use client";

import Link from "next/link";
import { useState } from "react";
import { dollars, money, share } from "./format";

export type Slice = { name: string; value: number; color: string; href?: string };

const R = 96; // outer radius, in the 200 × 200 viewBox
const r = 62; // inner radius

/** The path of one ring segment from angle `a` to `b` (radians, clockwise from 12 o'clock). */
function arc(a: number, b: number): string {
  // Rounded: Node's and the browser's sin/cos can differ in the last digit, a hydration mismatch.
  const pt = (rad: number, t: number) => `${(100 + rad * Math.sin(t)).toFixed(2)},${(100 - rad * Math.cos(t)).toFixed(2)}`;
  const large = b - a > Math.PI ? 1 : 0;
  return `M${pt(R, a)}A${R},${R} 0 ${large} 1 ${pt(R, b)}L${pt(r, b)}A${r},${r} 0 ${large} 0 ${pt(r, a)}Z`;
}

/**
 * A donut for one whole split into a few parts (six at most; the caller folds the rest into
 * "Other"). Each slice keeps its entity's colour. The legend beside it names every part with
 * its amount and share, so no value hides behind colour or hover; hovering or focusing a slice
 * or a legend row shows that part in the middle.
 */
export function DonutChart({ slices, total, label }: { slices: Slice[]; total: number; label: string }) {
  const [active, setActive] = useState<number | null>(null);
  const sum = slices.reduce((t, s) => t + s.value, 0);
  const turn = (upTo: number) => (slices.slice(0, upTo).reduce((t, s) => t + s.value, 0) / sum) * 2 * Math.PI;
  const arcs = slices.map((s, i) => ({ ...s, from: turn(i), to: turn(i + 1) }));
  const a = active === null ? null : slices[active];

  return (
    <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center">
      <svg viewBox="0 0 200 200" className="size-48 shrink-0" role="img" aria-label={`${label}: ${money(total)}`}>
        {arcs.length === 1 ? (
          <circle cx={100} cy={100} r={(R + r) / 2} fill="none" stroke={arcs[0].color} strokeWidth={R - r} />
        ) : (
          arcs.map((s, i) => (
            <path
              key={s.name}
              d={arc(s.from, s.to)}
              fill={s.color}
              stroke="var(--background)"
              strokeWidth={2}
              className="cursor-default transition-opacity"
              opacity={active === null || active === i ? 1 : 0.35}
              onPointerEnter={() => setActive(i)}
              onPointerLeave={() => setActive(null)}
            />
          ))
        )}
        <text x={100} y={a ? 92 : 96} textAnchor="middle" className="fill-zinc-500 text-[11px]">
          {a ? a.name : label}
        </text>
        <text x={100} y={a ? 112 : 116} textAnchor="middle" className="fill-foreground text-[17px] font-semibold tabular-nums">
          {dollars(a ? a.value : total)}
        </text>
        {a && (
          <text x={100} y={128} textAnchor="middle" className="fill-zinc-500 text-[11px] tabular-nums">
            {share(a.value, sum)}
          </text>
        )}
      </svg>
      <ul className="flex w-full flex-col text-sm" aria-label={`${label} by part`}>
        {slices.map((s, i) => (
          <li
            key={s.name}
            tabIndex={s.href ? undefined : 0}
            className={`flex items-center gap-2 rounded px-2 py-1.5 outline-offset-2 ${active === i ? "bg-zinc-100 dark:bg-zinc-800" : ""}`}
            onPointerEnter={() => setActive(i)}
            onPointerLeave={() => setActive(null)}
            onFocus={() => setActive(i)}
            onBlur={() => setActive(null)}
          >
            <span className="size-2.5 shrink-0 rounded-xs" style={{ background: s.color }} aria-hidden />
            {s.href ? (
              <Link href={s.href} className="flex-1 hover:underline">
                {s.name}
              </Link>
            ) : (
              <span className="flex-1">{s.name}</span>
            )}
            <span className="tabular-nums">{money(s.value)}</span>
            <span className="w-14 text-right text-zinc-500 tabular-nums">{share(s.value, sum)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
