import { Term } from "@/components/glossary/term";
import type { HoldingWithSecurity } from "@/server/sync/investments";

const money = (v: string | null, currency: string | null) =>
  v === null ? "—" : Number(v).toLocaleString("en-US", { style: "currency", currency: currency ?? "USD" });
const quantity = (v: string | null) =>
  v === null ? "—" : Number(v).toLocaleString("en-US", { maximumFractionDigits: 4 });

const SECURITY_TYPES: Record<string, string> = {
  equity: "Stock",
  etf: "ETF",
  "mutual fund": "Mutual fund",
  "fixed income": "Bond",
  cash: "Cash",
  derivative: "Derivative",
  cryptocurrency: "Crypto",
  loan: "Loan",
  other: "Other",
};

/** A Connection's Holdings, with the Security behind each. */
export function HoldingsTable({ list }: { list: HoldingWithSecurity[] }) {
  if (list.length === 0) return <p className="text-sm text-zinc-500">No Holdings synced yet.</p>;
  const noTicker = list.filter((h) => !h.security.tickerSymbol).length;
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold"><Term name="Holding">Holdings</Term></h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] text-left text-sm">
          <thead className="text-zinc-500">
            <tr>
              <th className="py-1 pr-4 font-medium"><Term name="Security" /></th>
              <th className="py-1 pr-4 font-medium">Type</th>
              <th className="py-1 pr-4 text-right font-medium">Quantity</th>
              <th className="py-1 pr-4 text-right font-medium">Price</th>
              <th className="py-1 text-right font-medium">Value</th>
            </tr>
          </thead>
          <tbody>
            {list.map((h) => (
              <tr key={`${h.accountId}|${h.securityId}`} className="border-t border-zinc-100 dark:border-zinc-800">
                <td className="py-2 pr-4">
                  {h.security.tickerSymbol ? (
                    <span className="mr-2 font-mono font-medium">{h.security.tickerSymbol}</span>
                  ) : (
                    <span className="mr-2 rounded bg-zinc-100 px-1.5 text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                      No <Term name="Ticker symbol" />
                    </span>
                  )}
                  <span className="text-zinc-600 dark:text-zinc-400">{h.security.name}</span>
                </td>
                <td className="py-2 pr-4 text-zinc-600 dark:text-zinc-400">
                  {SECURITY_TYPES[h.security.type ?? ""] ?? h.security.type ?? "—"}
                </td>
                <td className="py-2 pr-4 text-right tabular-nums">{quantity(h.quantity)}</td>
                <td className="py-2 pr-4 text-right tabular-nums">
                  {money(h.institutionPrice ?? h.security.closePrice, h.isoCurrencyCode)}
                </td>
                <td className="py-2 text-right tabular-nums">{money(h.institutionValue, h.isoCurrencyCode)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {noTicker > 0 && (
        <p className="text-xs text-zinc-500">
          {noTicker} {noTicker === 1 ? "Security has" : "Securities have"} no public Ticker symbol, which is common for
          workplace-plan funds. You&apos;ll map {noTicker === 1 ? "it" : "them"} to an Asset class on the Investments tab.
        </p>
      )}
    </div>
  );
}
