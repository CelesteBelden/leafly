import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Term } from "@/components/glossary/term";
import { ASSET_CLASSES } from "@/server/asset-classes";
import { formatMoney } from "@/server/balances";
import { getDb } from "@/server/db";
import { termSlug } from "@/server/glossary";
import { confirmedAllocations } from "@/server/fund-facts";
import { plaidEnv } from "@/server/plaid/client";
import { loadPortfolio, type Portfolio } from "@/server/portfolio";
import { applyStrategy, STRATEGIES, type Strategy } from "@/server/strategies";

export default function StrategiesPage() {
  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm">
        <Link href="/investments" className="text-emerald-700 underline dark:text-emerald-400">
          ← Investments
        </Link>
      </p>
      <h1 className="text-3xl font-semibold">Strategy explorer</h1>
      <p className="max-w-2xl text-zinc-600 dark:text-zinc-400">
        A <Term name="Strategy" /> is a well-known way of investing. Here&apos;s what each one would do with your{" "}
        <Term name="Portfolio" />: the <Term name="Asset allocation" /> it aims for, and how much would move in or out of each{" "}
        <Term name="Asset class" /> to get there. Exploring changes nothing.
      </p>
      <Suspense fallback={<p className="text-zinc-500">Loading your Portfolio…</p>}>
        <Strategies />
      </Suspense>
    </div>
  );
}

async function Strategies() {
  await connection();
  const db = await getDb();
  const p = await loadPortfolio(db, plaidEnv(), await confirmedAllocations(db));
  if (p.total === 0) return <p className="text-zinc-600 dark:text-zinc-400">Strategies are shown against your Holdings once you have some.</p>;
  return (
    <>
      {p.unsplitValue > 0 && (
        <p className="max-w-2xl text-sm text-zinc-500">
          Worked out on the {formatMoney(p.total - p.unsplitValue)} that&apos;s placed in Asset classes. The {formatMoney(p.unsplitValue)} in
          Funds not yet split is left out until their{" "}
          <Link href="/investments/funds" className="underline">
            Look-through allocation
          </Link>{" "}
          is confirmed.
        </p>
      )}
      {STRATEGIES.map((s) => (
        <StrategyCard key={s.name} s={s} p={p} />
      ))}
    </>
  );
}

const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;
const signed = (n: number) => (Math.abs(n) < 0.005 ? "—" : `${n > 0 ? "+" : "−"}${formatMoney(Math.abs(n))}`);

function StrategyCard({ s, p }: { s: Strategy; p: Portfolio }) {
  const { moves, moved } = applyStrategy(p, s);
  const placed = p.total - p.unsplitValue;
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <h2 className="text-xl font-semibold">
        <Term name={s.name} />
      </h2>
      <p className="max-w-2xl text-sm text-zinc-700 dark:text-zinc-300">{s.summary}</p>
      <Link href={`/investments/policy?strategy=${termSlug(s.name)}`} className="self-start text-sm text-emerald-700 underline dark:text-emerald-400">
        Adopt as a Policy revision
      </Link>
      <p className="text-sm">
        Aims for:{" "}
        {ASSET_CLASSES.filter((c) => s.allocation[c])
          .map((c) => `${c} ${pct(s.allocation[c]!)}`)
          .join(" · ")}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full max-w-2xl min-w-md text-left text-sm">
          <thead className="text-zinc-500">
            <tr>
              <th className="py-1 pr-4 font-medium">Asset class</th>
              <th className="py-1 pr-4 text-right font-medium">Now</th>
              <th className="py-1 pr-4 text-right font-medium">With this Strategy</th>
              <th className="py-1 text-right font-medium">Would move</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {moves.map((m) => (
              <tr key={m.assetClass} className="border-t border-zinc-100 dark:border-zinc-800">
                <td className="py-1.5 pr-4">{m.assetClass}</td>
                <td className="py-1.5 pr-4 text-right">
                  {formatMoney(m.now)} <span className="text-zinc-500">({pct(placed ? m.now / placed : 0)})</span>
                </td>
                <td className="py-1.5 pr-4 text-right">{formatMoney(m.target)}</td>
                <td className="py-1.5 text-right font-medium">{signed(m.move)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        About {formatMoney(moved)} would change Asset class, {pct(placed ? moved / placed : 0)} of the placed Portfolio. Learn more:{" "}
        {s.lessons.map((t, i) => (
          <span key={t}>
            {i > 0 && ", "}
            <Term name={t} />
          </span>
        ))}
        .
      </p>
    </section>
  );
}
