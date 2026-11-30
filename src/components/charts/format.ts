/** Money to the cent, for tooltips and table views. */
export const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

/** Money rounded to the dollar, for labels on a mark. */
export const dollars = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/** A part's share of a whole, to one decimal place: "12.5%". */
export const share = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 1000) / 10}%` : "0%");

/** A YYYY-MM-DD date as "Nov 29", or "Nov 29, 2026" with the year. */
export const day = (d: string, year = false) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(year ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });

const HUES = ["--viz-series", "--viz-2", "--viz-3", "--viz-4", "--viz-5", "--viz-6", "--viz-7"];

/**
 * A colour picked from a name, so a Category, Account or Holding wears the same colour in every
 * chart and every month. Two names can share one; their labels tell them apart. "Other (n)"
 * parts are gray. (The palette's red is left out: in a finance app it reads as a warning.)
 */
export function colorOf(name: string): string {
  if (name.startsWith("Other (")) return "var(--viz-other)";
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return `var(${HUES[h % HUES.length]})`;
}

/** A React useId() made safe for an SVG gradient's id and its url(#…) reference. */
export const svgId = (id: string) => id.replace(/[^\w-]/g, "");

/** The tooltip box every chart shares. */
export const TOOLTIP =
  "pointer-events-none absolute z-10 rounded-md border border-zinc-200 bg-white px-3 py-2 text-xs whitespace-nowrap shadow-sm dark:border-zinc-700 dark:bg-zinc-900";
