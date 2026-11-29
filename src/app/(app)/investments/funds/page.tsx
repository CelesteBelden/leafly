import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Term } from "@/components/glossary/term";
import { FundFactsEditor, LookUpFunds } from "@/components/investments/fund-facts-editor";
import { ASSET_CLASSES, type Allocation } from "@/server/asset-classes";
import { formatMoney } from "@/server/balances";
import { getDb } from "@/server/db";
import { listFunds, type Fund } from "@/server/fund-facts";
import { plaidEnv } from "@/server/plaid/client";

export default function FundsPage() {
  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm">
        <Link href="/investments" className="text-emerald-700 underline dark:text-emerald-400">
          ← Investments
        </Link>
      </p>
      <h1 className="text-3xl font-semibold">
        <Term name="Fund">Funds</Term>
      </h1>
      <p className="max-w-2xl text-zinc-600 dark:text-zinc-400">
        A Fund is a wrapper, not an <Term name="Asset class" />. Leafly counts each Fund by its <Term name="Look-through allocation" />,
        the split of what it holds, once you&apos;ve confirmed it. Claude can look each one up in the Fund company&apos;s public factsheet,
        along with its <Term name="Expense ratio" />.
      </p>
      <Suspense fallback={<p className="text-zinc-500">Loading Funds…</p>}>
        <Funds />
      </Suspense>
    </div>
  );
}

const split = (a: Allocation) =>
  ASSET_CLASSES.filter((c) => a[c])
    .map((c) => `${c} ${Math.round(a[c]! * 1000) / 10}%`)
    .join(" · ");

async function Funds() {
  await connection();
  const funds = await listFunds(await getDb(), plaidEnv());
  if (funds.length === 0) return <p className="text-zinc-600 dark:text-zinc-400">No Funds in your Portfolio.</p>;
  return (
    <>
      <LookUpFunds count={funds.filter((f) => !f.facts?.confirmedAt).length} />
      <ul className="flex flex-col divide-y divide-zinc-200 dark:divide-zinc-800">
        {funds.map((f) => (
          <FundRow key={f.securityId} f={f} />
        ))}
      </ul>
    </>
  );
}

function FundRow({ f }: { f: Fund }) {
  const facts = f.facts;
  const allocation = (facts?.allocation as Allocation | null) ?? null;
  const sources = (facts?.sources as string[] | undefined) ?? [];
  return (
    <li className="grid gap-3 py-4 sm:grid-cols-[1fr_auto]">
      <div className="flex min-w-0 flex-col gap-1 text-sm">
        <p className="text-base">
          {f.ticker && <span className="mr-2 font-mono font-medium">{f.ticker}</span>}
          {f.name}
        </p>
        <p className="text-zinc-600 tabular-nums dark:text-zinc-400">
          {f.type === "etf" ? "ETF" : "Mutual fund"} · {formatMoney(f.value)}
        </p>
        {!facts ? (
          <p className="text-zinc-500">Not looked up yet.</p>
        ) : (
          <>
            <p>
              <span className="font-medium">
                {facts.confirmedAt ? "Confirmed" : facts.source === "claude" ? "Suggested by Claude" : "Entered"}:
              </span>{" "}
              {allocation ? split(allocation) : "no Look-through allocation found"}
              {facts.expenseRatio !== null && <> · Expense ratio {Number(facts.expenseRatio)}%</>}
              {facts.broadIndex && <> · Broad index Fund</>}
            </p>
            {facts.note && facts.source === "claude" && <p className="text-zinc-600 dark:text-zinc-400">{facts.note}</p>}
            {(sources.length > 0 || facts.asOf) && (
              <p className="text-xs text-zinc-500">
                {facts.asOf && <>As of {facts.asOf}. </>}
                {sources.map((u, i) => (
                  <a key={u} href={u} target="_blank" rel="noreferrer noopener" className="mr-2 underline">
                    Source {i + 1}
                  </a>
                ))}
              </p>
            )}
          </>
        )}
      </div>
      <FundFactsEditor
        securityId={f.securityId}
        allocation={allocation}
        expenseRatio={facts?.expenseRatio ?? null}
        broadIndex={facts?.broadIndex ?? false}
        canConfirm={!!allocation && !facts?.confirmedAt}
      />
    </li>
  );
}
