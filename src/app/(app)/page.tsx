import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { NetWorthChart } from "@/components/charts/net-worth-chart";
import { NET_WORTH_SERIES } from "@/components/charts/net-worth-series";
import { MetricTiles } from "@/components/dashboard/metric-tiles";
import { Term } from "@/components/glossary/term";
import { formatMoney, formatMoneyTile, isLiability, summarizeBalances } from "@/server/balances";
import { listConnections } from "@/server/connections";
import { getDb } from "@/server/db";
import { confirmedAllocations } from "@/server/fund-facts";
import { dailyNetWorth, localDate, type NetWorthPoint } from "@/server/net-worth";
import { plaidEnv, PlaidConfigError } from "@/server/plaid/client";
import { loadPortfolio } from "@/server/portfolio";
import { monthlySpending } from "@/server/spending";
import { listUnusual } from "@/server/unusual";
import { CashDetail, InvestmentsDetail, NetWorthDetail, OwedDetail } from "./metric-details";
import { markExpectedAction } from "./unusual-actions";

export default function DashboardPage() {
  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-3xl font-semibold">Dashboard</h1>
      <Suspense fallback={<p className="text-zinc-500">Loading Accounts…</p>}>
        <Overview />
      </Suspense>
    </div>
  );
}

function UnusualCharges({ list }: { list: Awaited<ReturnType<typeof listUnusual>> }) {
  if (list.length === 0) return null;
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/40">
      <h2 className="text-lg font-semibold">
        <span aria-hidden>⚠ </span>
        {list.length} <Term name="Unusual charge">{list.length === 1 ? "Unusual charge" : "Unusual charges"}</Term> to review
      </h2>
      <ul className="flex flex-col divide-y divide-amber-200 text-sm dark:divide-amber-900">
        {list.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>
              <span className="font-medium">{u.merchantName ?? u.name}</span>{" "}
              <span className="tabular-nums">{formatMoney(u.amount)}</span>
              <span className="block text-xs text-zinc-600 dark:text-zinc-400">
                {longDay(u.date)} · {u.accountName} ·{" "}
                {[u.unfamiliar && "a merchant you haven't paid before", u.overThreshold && "above your threshold"].filter(Boolean).join(" and ")}
              </span>
            </span>
            <form action={markExpectedAction}>
              <input type="hidden" name="id" value={u.id} />
              <button
                type="submit"
                className="rounded border border-zinc-300 bg-white px-2 py-0.5 text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800"
              >
                Mark as expected
              </button>
            </form>
          </li>
        ))}
      </ul>
      <p className="text-xs text-zinc-600 dark:text-zinc-400">
        Marking one expected stops similar charges from that merchant being flagged. Not yours? Contact your bank.
      </p>
    </section>
  );
}

const longDay = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

function NetWorthOverTime({ points }: { points: NetWorthPoint[] }) {
  const shown = NET_WORTH_SERIES.filter((s) => points.some((p) => p[s.key] !== 0));
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold">
        <Term name="Net worth" /> over time
      </h2>
      {points.length < 2 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Leafly records your Net worth after every Sync.{" "}
          {points.length === 0
            ? "The first snapshot comes with the next Sync."
            : `The first was on ${longDay(points[0].date)}; the chart appears once there are two days.`}
        </p>
      ) : (
        <>
          <NetWorthChart points={points} />
          <details className="text-sm">
            <summary className="cursor-pointer text-zinc-600 underline dark:text-zinc-400">Show as a table</summary>
            <div className="mt-2 max-h-96 overflow-auto">
              <table className="w-full min-w-lg text-left">
                <thead className="text-zinc-500">
                  <tr>
                    <th className="py-1 pr-4 font-medium">Date</th>
                    <th className="py-1 pr-4 text-right font-medium">Net worth</th>
                    {shown.map((s) => (
                      <th key={s.key} className="py-1 pr-4 text-right font-medium">
                        {s.name}
                        {s.owed ? " (owed)" : ""}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[...points].reverse().map((p) => (
                    <tr key={p.date} className="border-t border-zinc-100 tabular-nums dark:border-zinc-800">
                      <td className="py-1 pr-4">{longDay(p.date)}</td>
                      <td className="py-1 pr-4 text-right font-medium">{formatMoney(p.netWorth)}</td>
                      {shown.map((s) => (
                        <td key={s.key} className="py-1 pr-4 text-right">
                          {formatMoney(p[s.key])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}

async function Overview() {
  await connection();
  let env: string;
  try {
    env = plaidEnv();
  } catch (e) {
    if (e instanceof PlaidConfigError) return <p role="alert" className="text-red-700 dark:text-red-400">{e.message}</p>;
    throw e;
  }
  // Only the active Plaid environment: Sandbox test data never mixes with real balances.
  const db = await getDb();
  const list = (await listConnections(db)).filter((c) => c.plaidEnv === env);
  if (list.length === 0) {
    return (
      <p className="text-zinc-600 dark:text-zinc-400">
        No <Term name="Connection">Connections</Term> yet.{" "}
        <Link href="/settings/connections" className="text-emerald-700 underline dark:text-emerald-400">
          Add your bank or brokerage
        </Link>{" "}
        to see your <Term name="Account">Accounts</Term> here.
      </p>
    );
  }
  const accounts = list.flatMap((c) => c.accounts);
  const s = summarizeBalances(accounts);
  const [points, months, portfolio, unusual] = await Promise.all([
    dailyNetWorth(db, env),
    monthlySpending(db, env),
    confirmedAllocations(db).then((a) => loadPortfolio(db, env, a)),
    listUnusual(db, env),
  ]);
  return (
    <>
      <UnusualCharges list={unusual} />

      <MetricTiles
        metrics={[
          {
            key: "net-worth",
            name: "Net worth",
            label: <Term name="Net worth" />,
            value: formatMoneyTile(s.netWorth),
            note: "Assets minus what you owe",
            detail: <NetWorthDetail s={s} points={points} />,
          },
          {
            key: "cash",
            name: "Cash",
            label: "Cash",
            value: formatMoneyTile(s.cash),
            note: "Checking and savings",
            detail: <CashDetail accounts={accounts} points={points} month={months.at(-1)} today={localDate(new Date())} />,
          },
          {
            key: "investments",
            name: "Investments",
            label: "Investments",
            value: formatMoneyTile(s.investments),
            note: "Brokerage, 401(k), HSA",
            detail: <InvestmentsDetail p={portfolio} points={points} />,
          },
          {
            key: "owed",
            name: "Owed",
            label: "Owed",
            value: formatMoneyTile(s.liabilities),
            note: s.loans > 0 ? "Credit cards and loans" : "Credit cards",
            detail: <OwedDetail s={s} accounts={accounts} points={points} />,
          },
        ]}
      />

      <NetWorthOverTime points={points} />

      <section className="flex flex-col gap-6">
        <h2 className="text-xl font-semibold">
          <Term name="Account">Accounts</Term>
        </h2>
        {list.map((c) => (
          <article key={c.id} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-semibold">{c.institutionName}</h3>
              <span className="text-xs text-zinc-500">
                {c.lastSyncedAt ? `Last synced ${c.lastSyncedAt.toLocaleString()}` : "Not synced yet"}
                {c.health !== "ok" && (
                  <Link href="/settings/connections" className="ml-2 text-red-700 underline dark:text-red-400">
                    Needs attention
                  </Link>
                )}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-lg text-left text-sm">
                <thead className="text-zinc-500">
                  <tr>
                    <th className="py-1 pr-4 font-medium">
                      <Term name="Account" />
                    </th>
                    <th className="py-1 pr-4 font-medium">Type</th>
                    <th className="py-1 pr-4 text-right font-medium">
                      <Term name="Current balance" />
                    </th>
                    <th className="py-1 text-right font-medium">
                      <Term name="Available balance" />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {c.accounts.map((a) => (
                    <tr key={a.id} className="border-t border-zinc-100 dark:border-zinc-800">
                      <td className="py-2 pr-4">
                        {a.name}
                        {a.mask && <span className="ml-2 font-mono text-zinc-500">••{a.mask}</span>}
                      </td>
                      <td className="py-2 pr-4 text-zinc-600 dark:text-zinc-400">
                        {a.subtype ?? a.type}
                        {isLiability(a.type) && <span className="ml-1 text-xs">(owed)</span>}
                      </td>
                      <td className="py-2 pr-4 text-right tabular-nums">{formatMoney(a.currentBalance, a.isoCurrencyCode)}</td>
                      <td className="py-2 text-right tabular-nums">{formatMoney(a.availableBalance, a.isoCurrencyCode)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
        ))}
      </section>
    </>
  );
}
