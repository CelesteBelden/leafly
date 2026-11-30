import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Term } from "@/components/glossary/term";
import { Tile } from "@/components/tile";
import { formatMoney, formatMoneyTile } from "@/server/balances";
import { getDb } from "@/server/db";
import { localDate } from "@/server/net-worth";
import { plaidEnv, PlaidConfigError } from "@/server/plaid/client";
import { listRecurring, type RecurringCharge } from "@/server/recurring";
import { decideRecurringAction } from "./actions";

export default function RecurringPage() {
  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-3xl font-semibold">
        <Term name="Recurring charge">Recurring charges</Term>
      </h1>
      <Suspense fallback={<p className="text-zinc-500">Looking for Recurring charges…</p>}>
        <RecurringView />
      </Suspense>
    </div>
  );
}

const button = "rounded border border-zinc-300 px-2 py-0.5 text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800";
const shortDay = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function Decide({ r, decision, label }: { r: RecurringCharge; decision: string; label: string }) {
  return (
    <form action={decideRecurringAction}>
      <input type="hidden" name="key" value={r.merchantKey} />
      <input type="hidden" name="decision" value={decision} />
      <button type="submit" className={button} aria-label={`${label}: ${r.merchant}`}>
        {label}
      </button>
    </form>
  );
}

function Table({ list, dismissed = false }: { list: RecurringCharge[]; dismissed?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-2xl text-left text-sm">
        <thead className="text-zinc-500">
          <tr>
            <th className="py-1 pr-4 font-medium">Merchant</th>
            <th className="py-1 pr-4 font-medium">How often</th>
            <th className="py-1 pr-4 text-right font-medium">Last amount</th>
            <th className="py-1 pr-4 font-medium">Last charged</th>
            <th className="py-1 pr-4 text-right font-medium">Per year</th>
            <th className="py-1 font-medium">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {list.map((r) => (
            <tr key={r.merchantKey} className="border-t border-zinc-100 align-top dark:border-zinc-800">
              <td className="py-2 pr-4">
                {r.merchant}
                {r.decision === "confirmed" && (
                  <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-xs text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200">
                    Confirmed
                  </span>
                )}
                {r.category && <span className="block text-xs text-zinc-500">{r.category}</span>}
              </td>
              <td className="py-2 pr-4">
                {r.frequency}
                <span className="block text-xs text-zinc-500">{r.charges} charges</span>
              </td>
              <td className="py-2 pr-4 text-right tabular-nums">{formatMoney(r.lastAmount)}</td>
              <td className="py-2 pr-4 whitespace-nowrap">
                {shortDay(r.lastDate)}
                {r.overdue && <span className="block text-xs text-amber-800 dark:text-amber-300">None since: may have stopped</span>}
              </td>
              <td className="py-2 pr-4 text-right font-medium tabular-nums">{formatMoney(r.yearlyCost)}</td>
              <td className="py-2">
                <div className="flex justify-end gap-2">
                  {dismissed || r.decision === "confirmed" ? (
                    <Decide r={r} decision="clear" label={dismissed ? "Restore" : "Undo"} />
                  ) : (
                    <>
                      <Decide r={r} decision="confirmed" label="Confirm" />
                      <Decide r={r} decision="dismissed" label="Dismiss" />
                    </>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function RecurringView() {
  await connection();
  let env: string;
  try {
    env = plaidEnv();
  } catch (e) {
    if (e instanceof PlaidConfigError) return <p role="alert" className="text-red-700 dark:text-red-400">{e.message}</p>;
    throw e;
  }
  const all = await listRecurring(await getDb(), env, localDate(new Date()));
  const active = all.filter((r) => r.decision !== "dismissed");
  const dismissed = all.filter((r) => r.decision === "dismissed");
  const confirmed = active.filter((r) => r.decision === "confirmed");
  const total = (list: RecurringCharge[]) => list.reduce((t, r) => t + r.yearlyCost, 0);

  if (all.length === 0) {
    return (
      <p className="text-zinc-600 dark:text-zinc-400">
        No Recurring charges found yet. Leafly looks for the same merchant charging a similar amount at a regular
        interval, so it needs a few months of <Term name="Transaction">Transactions</Term>.{" "}
        <Link href="/settings/connections" className="text-emerald-700 underline dark:text-emerald-400">
          Check your Connections
        </Link>
        .
      </p>
    );
  }
  return (
    <>
      <section aria-label="Yearly cost" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Tile label="Confirmed, per year" value={formatMoneyTile(total(confirmed))} note={`${confirmed.length} confirmed`} />
        <Tile label="Everything detected, per year" value={formatMoneyTile(total(active))} note={`${active.length} not dismissed`} />
      </section>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Found from your bank and credit card history: the same merchant, a similar amount, at a regular interval.
        Confirm the ones that are real; dismiss the rest. Yearly cost is the last amount times how often it&apos;s charged.
      </p>
      {active.length > 0 && <Table list={active} />}
      {dismissed.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-zinc-600 underline dark:text-zinc-400">
            Dismissed ({dismissed.length})
          </summary>
          <div className="mt-2">
            <Table list={dismissed} dismissed />
          </div>
        </details>
      )}
    </>
  );
}
