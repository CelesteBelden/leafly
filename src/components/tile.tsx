import type { ReactNode } from "react";

/** A stat tile: label, value and an optional note (dataviz figure contract). */
export function Tile({ label, value, note }: { label: ReactNode; value: string; note?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <span className="text-sm text-zinc-600 dark:text-zinc-400">{label}</span>
      <span className="text-2xl font-semibold">{value}</span>
      {note && <span className="text-xs text-zinc-500">{note}</span>}
    </div>
  );
}
