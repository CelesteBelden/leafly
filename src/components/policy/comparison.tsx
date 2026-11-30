import type { Comparison } from "@/server/policy";

const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n * 10000) / 100}%`);

/** A Policy revision's before and after: Target allocation, Limits, and every changed line. */
export function ComparisonView({ comparison }: { comparison: Comparison }) {
  return (
    <>
      <div className="grid gap-6 sm:grid-cols-2">
        <table className="text-left text-sm">
          <caption className="pb-1 text-left font-medium">Target allocation</caption>
          <thead className="text-zinc-500">
            <tr>
              <th className="py-1 pr-3 font-medium">Asset class</th>
              <th className="py-1 pr-3 text-right font-medium">Before</th>
              <th className="py-1 text-right font-medium">After</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {comparison.targets.map((r) => (
              <tr key={r.assetClass} className={`border-t border-zinc-100 dark:border-zinc-800 ${r.before !== r.after || r.driftBefore !== r.driftAfter ? "font-semibold" : ""}`}>
                <td className="py-1 pr-3">{r.assetClass}</td>
                <td className="py-1 pr-3 text-right">
                  {pct(r.before)} {r.driftBefore !== null && <span className="text-xs font-normal text-zinc-500">±{pct(r.driftBefore)}</span>}
                </td>
                <td className="py-1 text-right">
                  {pct(r.after)} {r.driftAfter !== null && <span className="text-xs font-normal text-zinc-500">±{pct(r.driftAfter)}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {comparison.limits.length > 0 && (
          <table className="self-start text-left text-sm">
            <caption className="pb-1 text-left font-medium">Limits</caption>
            <tbody className="tabular-nums">
              {comparison.limits.map((r) => (
                <tr key={r.name} className={`border-t border-zinc-100 dark:border-zinc-800 ${r.before !== r.after ? "font-semibold" : ""}`}>
                  <td className="py-1 pr-3">{r.name}</td>
                  <td className="py-1 pr-3 text-right">{pct(r.before)}</td>
                  <td className="py-1 text-right">{pct(r.after)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div>
        <p className="pb-1 text-sm font-medium">Every changed line</p>
        <pre className="overflow-x-auto rounded-md border border-zinc-200 p-3 text-xs dark:border-zinc-800">
          {comparison.lines
            .filter((l) => l.kind !== "same")
            .map((l, i) => (
              <div key={i} className={l.kind === "added" ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 line-through dark:text-red-400"}>
                <span className="sr-only">{l.kind === "added" ? "Added: " : "Removed: "}</span>
                {l.kind === "added" ? "+ " : "− "}
                {l.text || " "}
              </div>
            ))}
        </pre>
      </div>
    </>
  );
}
