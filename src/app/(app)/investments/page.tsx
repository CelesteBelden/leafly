import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { Term } from "@/components/glossary/term";
import { Tile } from "@/components/tile";
import { formatMoney, formatMoneyTile } from "@/server/balances";
import { getDb } from "@/server/db";
import { confirmedAllocations } from "@/server/fund-facts";
import { plaidEnv, PlaidConfigError } from "@/server/plaid/client";
import { ASSET_CLASSES, assetClassSlug, loadPortfolio, type Portfolio, type Slice } from "@/server/portfolio";

export default function InvestmentsPage({ searchParams }: PageProps<"/investments">) {
  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-3xl font-semibold">Investments</h1>
      <Suspense fallback={<p className="text-zinc-500">Loading your Portfolio…</p>}>
        <Investments searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 1000) / 10}%` : "0%");

async function Investments({ searchParams }: { searchParams: PageProps<"/investments">["searchParams"] }) {
  await connection();
  let env: string;
  try {
    env = plaidEnv();
  } catch (e) {
    if (e instanceof PlaidConfigError) return <p role="alert" className="text-red-700 dark:text-red-400">{e.message}</p>;
    throw e;
  }
  const db = await getDb();
  const p = await loadPortfolio(db, env, await confirmedAllocations(db));
  const count = p.classes.reduce((n, c) => n + c.slices.filter((s) => s.share === 1).length, 0) + p.unsplit.length + splitFunds(p);
  if (count === 0) {
    return (
      <p className="text-zinc-600 dark:text-zinc-400">
        No <Term name="Holding">Holdings</Term> yet.{" "}
        <Link href="/connections" className="text-emerald-700 underline dark:text-emerald-400">
          Add an investment Connection
        </Link>{" "}
        to see them here.
      </p>
    );
  }
  const view = (await searchParams).view;
  const selected = ASSET_CLASSES.find((c) => assetClassSlug(c) === view);
  const shown = selected ? p.classes.filter((c) => c.assetClass === selected) : p.classes.filter((c) => c.slices.length > 0);

  return (
    <>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Tile label={<Term name="Portfolio" />} value={formatMoneyTile(p.total)} note="Every Holding, at its last Sync" />
        <Tile label={<Term name="Holding">Holdings</Term>} value={String(count)} />
        {p.unsplit.length > 0 && (
          <Tile label="Funds not yet split" value={formatMoneyTile(p.unsplitValue)} note={`${pct(p.unsplitValue, p.total)} of the Portfolio`} />
        )}
      </div>

      <Allocation p={p} selected={selected} />
      <p className="-mt-4 text-sm">
        <Link href="/investments/funds" className="text-emerald-700 underline dark:text-emerald-400">
          Funds and their Look-through allocations
        </Link>
      </p>

      <nav aria-label="Asset class views" className="flex flex-wrap gap-2 text-sm">
        <ViewLink href="/investments" current={!selected}>
          All
        </ViewLink>
        {ASSET_CLASSES.map((c) => (
          <ViewLink key={c} href={`/investments?view=${assetClassSlug(c)}`} current={c === selected}>
            {c}
          </ViewLink>
        ))}
      </nav>

      {shown.map((c) => (
        <section key={c.assetClass} className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold">
            {c.assetClass}: {formatMoney(c.value)}
          </h2>
          {c.slices.length === 0 ? (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">Nothing in {c.assetClass.toLowerCase()} yet.</p>
          ) : (
            <Slices list={c.slices} />
          )}
        </section>
      ))}

      {p.unsplit.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-xl font-semibold">Funds not yet split</h2>
          <p className="max-w-2xl text-sm text-zinc-600 dark:text-zinc-400">
            A <Term name="Fund" /> is a wrapper, not an <Term name="Asset class" />. Each one counts toward the Asset classes it
            holds once its <Term name="Look-through allocation" /> is confirmed. Until then it&apos;s left out of the Asset class totals.{" "}
            <Link href="/investments/funds" className="text-emerald-700 underline dark:text-emerald-400">
              Look up and confirm Funds
            </Link>
          </p>
          <Slices list={p.unsplit.map((h) => ({ ...h, share: 1, sliceValue: h.value }))} />
        </section>
      )}
    </>
  );
}

/** Split Funds appear once per Asset class they hold; count each once. */
const splitFunds = (p: Portfolio) =>
  new Set(p.classes.flatMap((c) => c.slices.filter((s) => s.share < 1).map((s) => `${s.accountId}|${s.securityId}`))).size;

function ViewLink({ href, current, children }: { href: string; current: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={`rounded-full border px-3 py-1 ${current ? "border-emerald-700 bg-emerald-700 text-white" : "border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"}`}
    >
      {children}
    </Link>
  );
}

/** Asset allocation as a bar list: one row per Asset class, its value and share printed beside its bar. */
function Allocation({ p, selected }: { p: Portfolio; selected?: string }) {
  const rows = [
    ...p.classes.map((c) => ({ label: c.assetClass, value: c.value, href: `/investments?view=${assetClassSlug(c.assetClass)}` })),
    ...(p.unsplit.length ? [{ label: "Funds not yet split", value: p.unsplitValue, href: undefined }] : []),
  ];
  const largest = Math.max(...rows.map((r) => r.value), 1);
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold">
        <Term name="Asset allocation" />
      </h2>
      <table className="w-full max-w-2xl text-sm">
        <thead className="sr-only">
          <tr>
            <th>Asset class</th>
            <th>Bar</th>
            <th>Value</th>
            <th>Share of the Portfolio</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <td className="py-1.5 pr-3 whitespace-nowrap">
                {r.href ? (
                  <Link href={r.href} className={`hover:underline ${r.label === selected ? "font-semibold" : ""}`}>
                    {r.label}
                  </Link>
                ) : (
                  <span className="text-zinc-600 dark:text-zinc-400">{r.label}</span>
                )}
              </td>
              <td className="w-full py-1.5" aria-hidden>
                <div className={`h-3 rounded-r-sm ${r.href ? "bg-viz-series" : "bg-viz-axis"}`} style={{ width: `${(r.value / largest) * 100}%` }} />
              </td>
              <td className="py-1.5 pl-3 text-right whitespace-nowrap tabular-nums">{formatMoney(r.value)}</td>
              <td className="py-1.5 pl-3 text-right text-zinc-600 tabular-nums dark:text-zinc-400">{pct(r.value, p.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const TYPES: Record<string, string> = {
  equity: "Stock",
  etf: "ETF",
  "mutual fund": "Mutual fund",
  "fixed income": "Bond",
  cash: "Cash",
  cryptocurrency: "Crypto",
};

function Slices({ list }: { list: Slice[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-2xl text-left text-sm">
        <thead className="text-zinc-500">
          <tr>
            <th className="py-1 pr-4 font-medium">
              <Term name="Security" />
            </th>
            <th className="py-1 pr-4 font-medium">Type</th>
            <th className="py-1 pr-4 font-medium">
              <Term name="Account" />
            </th>
            <th className="py-1 text-right font-medium">Value</th>
          </tr>
        </thead>
        <tbody>
          {list.map((s) => (
            <tr key={`${s.accountId}|${s.securityId}`} className="border-t border-zinc-100 dark:border-zinc-800">
              <td className="py-2 pr-4">
                {s.ticker && <span className="mr-2 font-mono font-medium">{s.ticker}</span>}
                <span className="text-zinc-600 dark:text-zinc-400">{s.name}</span>
              </td>
              <td className="py-2 pr-4 text-zinc-600 dark:text-zinc-400">{TYPES[s.type ?? ""] ?? s.type ?? "—"}</td>
              <td className="py-2 pr-4 text-zinc-600 dark:text-zinc-400">
                {s.institution} · {s.account}
              </td>
              <td className="py-2 text-right tabular-nums">
                {formatMoney(s.sliceValue)}
                {s.share < 1 && (
                  <span className="block text-xs text-zinc-500">
                    {Math.round(s.share * 100)}% of {formatMoney(s.value)}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
