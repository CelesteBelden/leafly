import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { Reply } from "@/components/ai/reply";
import { Term } from "@/components/glossary/term";
import { AllocationDonut, HoldingBubbles } from "@/components/investments/portfolio-charts";
import { Tile } from "@/components/tile";
import { formatMoney, formatMoneyTile } from "@/server/balances";
import { getDb } from "@/server/db";
import { concentration, fundCosts } from "@/server/costs";
import { confirmedAllocations, listFunds } from "@/server/fund-facts";
import { drift, IpsError, loadIps } from "@/server/ips";
import { plaidEnv, PlaidConfigError } from "@/server/plaid/client";
import {
  accountsAwaitingHoldings,
  ASSET_CLASSES,
  assetClassSlug,
  loadPortfolio,
  type AccountAwaitingHoldings,
  type Portfolio,
  type Slice,
} from "@/server/portfolio";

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

/** Investment Accounts Leafly knows the balance of, but not yet what they hold. */
function AwaitingHoldings({ list }: { list: AccountAwaitingHoldings[] }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-xl font-semibold">Waiting for Holdings</h2>
      <p className="max-w-2xl text-sm text-zinc-600 dark:text-zinc-400">
        Plaid has sent these <Term name="Account">Accounts</Term> and their <Term name="Current balance" />, but not yet their{" "}
        <Term name="Holding">Holdings</Term>. A new Connection&apos;s investment data can take a while to arrive, and every Sync
        checks again. Until then they&apos;re left out of the <Term name="Portfolio" /> and its Asset classes.
      </p>
      <ul className="flex flex-col divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
        {list.map((a) => (
          <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
            <span>
              {a.name}
              <span className="text-zinc-500">
                {" "}
                · {a.institution}
                {a.subtype && <> · {a.subtype}</>}
              </span>
            </span>
            <span className="tabular-nums">{a.currentBalance === null ? "—" : formatMoney(a.currentBalance)}</span>
          </li>
        ))}
      </ul>
    </section>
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
  const [p, awaiting] = await Promise.all([loadPortfolio(db, env, await confirmedAllocations(db)), accountsAwaitingHoldings(db, env)]);
  const count = p.classes.reduce((n, c) => n + c.slices.filter((s) => s.share === 1).length, 0) + p.unsplit.length + splitFunds(p);
  if (count === 0) {
    if (awaiting.length > 0) return <AwaitingHoldings list={awaiting} />;
    return (
      <p className="text-zinc-600 dark:text-zinc-400">
        No <Term name="Holding">Holdings</Term> yet.{" "}
        <Link href="/settings/connections" className="text-emerald-700 underline dark:text-emerald-400">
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

      {awaiting.length > 0 && <AwaitingHoldings list={awaiting} />}

      <Allocation p={p} />
      <p className="-mt-4 text-sm">
        <Link href="/investments/funds" className="text-emerald-700 underline dark:text-emerald-400">
          Funds and their Look-through allocations
        </Link>
        {" · "}
        <Link href="/investments/strategies" className="text-emerald-700 underline dark:text-emerald-400">
          Strategy explorer
        </Link>
      </p>

      <DriftSection p={p} />
      <ConcentrationSection p={p} env={env} />
      <CostsSection p={p} env={env} />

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

const points = (d: number) => `${d >= 0 ? "+" : "−"}${Math.abs(Math.round(d * 1000) / 10)} pts`;

/** The Asset allocation against the IPS's Target allocation, with Drift per Asset class. */
async function DriftSection({ p }: { p: Portfolio }) {
  let ips;
  try {
    ips = await loadIps();
  } catch (e) {
    if (!(e instanceof IpsError)) throw e;
    return (
      <section className="flex flex-col gap-2">
        <h2 className="text-xl font-semibold">
          <Term name="Drift" />
        </h2>
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {e.message} Fix it in data/investment-policy.md.
        </p>
      </section>
    );
  }
  if (!ips) {
    return (
      <section className="flex flex-col gap-2">
        <h2 className="text-xl font-semibold">
          <Term name="Drift" />
        </h2>
        <p className="max-w-2xl text-sm text-zinc-600 dark:text-zinc-400">
          Drift needs your <Term name="Investment Policy Statement (IPS)">IPS</Term>. Copy <code>data/investment-policy.md.example</code> to{" "}
          <code>data/investment-policy.md</code> and make it your own: Leafly reads its <Term name="Target allocation" /> table.{" "}
          Or{" "}
          <Link href="/investments/policy" className="text-emerald-700 underline dark:text-emerald-400">
            write it here
          </Link>
          .
        </p>
      </section>
    );
  }
  const rows = drift(p, ips.targets).filter((r) => r.target > 0 || r.value > 0);
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold">
        <Term name="Drift" /> from your <Term name="Target allocation" />
      </h2>
      <div className="overflow-x-auto">
        <table className="w-full max-w-3xl min-w-md text-left text-sm">
          <thead className="text-zinc-500">
            <tr>
              <th className="py-1 pr-4 font-medium">Asset class</th>
              <th className="py-1 pr-4 text-right font-medium">Now</th>
              <th className="py-1 pr-4 text-right font-medium">Target</th>
              <th className="py-1 pr-4 text-right font-medium">Drift</th>
              <th className="py-1 font-medium">
                <span className="sr-only">Within the allowed drift?</span>
              </th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.map((r) => (
              <tr key={r.assetClass} className="border-t border-zinc-100 dark:border-zinc-800">
                <td className="py-2 pr-4">{r.assetClass}</td>
                <td className="py-2 pr-4 text-right">{pct(r.current, 1)}</td>
                <td className="py-2 pr-4 text-right">{pct(r.target, 1)}</td>
                <td className="py-2 pr-4 text-right">{points(r.drift)}</td>
                <td className="py-2 text-xs">
                  {r.outside ? (
                    <span className="font-medium text-amber-700 dark:text-amber-400">
                      <span aria-hidden>⚠ </span>
                      {r.allowedDrift === null ? "Not in your Target allocation" : `Past ±${Math.round(r.allowedDrift * 100)} pts`}
                    </span>
                  ) : (
                    <span className="text-zinc-500">Within ±{Math.round((r.allowedDrift ?? 0) * 100)} pts</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {p.unsplitValue > 0 && (
        <p className="text-xs text-zinc-500">
          Measured without the {formatMoney(p.unsplitValue)} in Funds not yet split, since they can&apos;t be placed until their Look-through
          allocation is confirmed.
        </p>
      )}
      <details className="text-sm">
        <summary className="cursor-pointer text-zinc-600 underline dark:text-zinc-400">Read your IPS</summary>
        <div className="mt-2 max-w-2xl">
          <Reply text={ips.text} done />
        </div>
      </details>
      <Link href="/investments/policy" className="self-start text-sm text-emerald-700 underline dark:text-emerald-400">
        Change your IPS (Policy revision)
      </Link>
    </section>
  );
}

/** The IPS, or null when it's missing or malformed (the Drift section explains which). */
const ipsOrNull = () =>
  loadIps().catch((e) => {
    if (e instanceof IpsError) return null;
    throw e;
  });

const ratio = (f: number) => `${Math.round(f * 10000) / 100}%`;
const Warn = ({ children }: { children: ReactNode }) => (
  <span className="font-medium text-amber-700 dark:text-amber-400">
    <span aria-hidden>⚠ </span>
    {children}
  </span>
);

/** Securities, sectors and Asset classes above the IPS's limits. */
async function ConcentrationSection({ p, env }: { p: Portfolio; env: string }) {
  const [funds, ips] = await Promise.all([listFunds(await getDb(), env), ipsOrNull()]);
  const broad = new Set(funds.filter((f) => f.facts?.confirmedAt && f.facts.broadIndex).map((f) => f.securityId));
  const c = concentration(p, ips ? drift(p, ips.targets) : [], ips?.limits ?? null, broad);
  const limits = ips?.limits;
  const name = (s: { ticker: string | null; name: string | null }) => [s.ticker, s.name].filter(Boolean).join(" ");
  const flags = [
    ...c.securities.filter((s) => s.overLimit).map((s) => `${name(s)} is ${pct(s.share, 1)} of the Portfolio, above your ${ratio(limits!.maxSecurity!)} limit for a single Security.`),
    ...c.sectors.filter((s) => s.overLimit).map((s) => `The ${s.sector} sector is ${pct(s.share, 1)} of the Portfolio, above your ${ratio(limits!.maxSector!)} limit for a sector.`),
    ...c.assetClasses.map((a) => `${a.assetClass} is ${pct(a.share, 1)} of the split Portfolio, above its ${ratio(a.ceiling)} ceiling (Target plus allowed drift).`),
  ];
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold">
        <Term name="Concentration risk" />
      </h2>
      {!limits?.maxSecurity && !limits?.maxSector && (
        <p className="max-w-2xl text-sm text-zinc-600 dark:text-zinc-400">
          Add a Limits table to your <Term name="Investment Policy Statement (IPS)">IPS</Term> (see the example) to flag a single Security
          or sector that grows too large.
        </p>
      )}
      {flags.length > 0 ? (
        <ul className="flex flex-col gap-1 text-sm">
          {flags.map((f) => (
            <li key={f}>
              <Warn>{f}</Warn>
            </li>
          ))}
        </ul>
      ) : (
        limits && <p className="text-sm text-zinc-600 dark:text-zinc-400">Nothing is above your limits.</p>
      )}
      <div className="grid gap-6 sm:grid-cols-2">
        <table className="text-left text-sm">
          <caption className="pb-1 text-left text-zinc-500">Largest Securities</caption>
          <tbody className="tabular-nums">
            {c.securities.slice(0, 5).map((s) => (
              <tr key={s.securityId} className="border-t border-zinc-100 dark:border-zinc-800">
                <td className="py-1.5 pr-3">
                  {s.ticker && <span className="mr-2 font-mono font-medium">{s.ticker}</span>}
                  <span className="text-zinc-600 dark:text-zinc-400">{s.name}</span>
                  {s.exempt && <span className="block text-xs text-zinc-500">{s.exempt}, so exempt from the single-Security limit</span>}
                </td>
                <td className="py-1.5 text-right">{pct(s.share, 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {c.sectors.length > 0 && (
          <table className="self-start text-left text-sm">
            <caption className="pb-1 text-left text-zinc-500">Sectors of individual Securities</caption>
            <tbody className="tabular-nums">
              {c.sectors.map((s) => (
                <tr key={s.sector} className="border-t border-zinc-100 dark:border-zinc-800">
                  <td className="py-1.5 pr-3">{s.sector}</td>
                  <td className="py-1.5 text-right">{pct(s.share, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}

/** Each Fund's Expense ratio and yearly cost, and the Portfolio's weighted Expense ratio. */
async function CostsSection({ p, env }: { p: Portfolio; env: string }) {
  const [funds, ips] = await Promise.all([listFunds(await getDb(), env), ipsOrNull()]);
  if (funds.length === 0) return null;
  const c = fundCosts(funds, p.total, ips?.limits ?? null);
  const max = ips?.limits.maxExpenseRatio;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold">
        <Term name="Expense ratio">Expense ratios</Term>
      </h2>
      <p className="max-w-2xl text-sm text-zinc-600 dark:text-zinc-400">
        Your Funds cost about {formatMoney(c.yearlyCost)} a year: a weighted Expense ratio of {ratio(c.weighted)} across the whole Portfolio.
        {c.unknown > 0 && (
          <>
            {" "}
            {c.unknown} Fund{c.unknown === 1 ? " has" : "s have"} no confirmed Expense ratio yet and{" "}
            {c.unknown === 1 ? "isn't" : "aren't"} counted:{" "}
            <Link href="/investments/funds" className="text-emerald-700 underline dark:text-emerald-400">
              confirm them
            </Link>
            .
          </>
        )}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full max-w-3xl min-w-md text-left text-sm">
          <thead className="text-zinc-500">
            <tr>
              <th className="py-1 pr-4 font-medium">
                <Term name="Fund" />
              </th>
              <th className="py-1 pr-4 text-right font-medium">Expense ratio</th>
              <th className="py-1 pr-4 text-right font-medium">Yearly cost</th>
              <th className="py-1 font-medium">
                <span className="sr-only">Within your limit?</span>
              </th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {c.funds.map((f) => (
              <tr key={f.securityId} className="border-t border-zinc-100 dark:border-zinc-800">
                <td className="py-2 pr-4">
                  {f.ticker && <span className="mr-2 font-mono font-medium">{f.ticker}</span>}
                  <span className="text-zinc-600 dark:text-zinc-400">{f.name}</span>
                </td>
                <td className="py-2 pr-4 text-right">{f.expenseRatio === null ? "—" : ratio(f.expenseRatio)}</td>
                <td className="py-2 pr-4 text-right">{f.yearlyCost === null ? "—" : formatMoney(f.yearlyCost)}</td>
                <td className="py-2 text-xs">{f.overLimit && max != null && <Warn>Above your {ratio(max)} limit</Warn>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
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

/** Asset allocation as a donut (each Asset class opens its view), beside every Holding as a bubble. */
function Allocation({ p }: { p: Portfolio }) {
  return (
    <div className="grid gap-x-10 gap-y-8 md:grid-cols-2">
      <section className="flex min-w-0 flex-col gap-3">
        <h2 className="text-xl font-semibold">
          <Term name="Asset allocation" />
        </h2>
        <AllocationDonut p={p} links />
      </section>
      <section className="flex min-w-0 flex-col gap-3">
        <h2 className="text-xl font-semibold">
          <Term name="Holding">Holdings</Term> by value
        </h2>
        <HoldingBubbles p={p} height={280} />
      </section>
    </div>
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
