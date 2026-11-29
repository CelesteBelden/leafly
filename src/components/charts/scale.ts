/** A y-axis from `min` to `max` (always including 0) with about `count` clean ticks: 1, 2 or 5 × 10ⁿ apart. */
export function niceScale(min: number, max: number, count = 4): { lo: number; hi: number; ticks: number[] } {
  const a = Math.min(0, min);
  const b = Math.max(0, max);
  const raw = (b - a || count) / count; // all zeros: a $0–$1 axis
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((s) => s >= raw)!;
  const lo = Math.floor(a / step) * step;
  const hi = Math.max(Math.ceil(b / step) * step, lo + step); // never a zero-height axis
  const ticks: number[] = [];
  for (let t = lo; t <= hi + step / 2; t += step) ticks.push(Math.round(t / step) * step);
  return { lo, hi, ticks };
}

/** Axis money: in full under $10,000 ($2,500), compact from there ($25K). */
export function axisMoney(n: number, largest: number): string {
  const compact = Math.abs(largest) >= 10_000;
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    notation: compact ? "compact" : "standard",
    maximumFractionDigits: 0,
  });
}
