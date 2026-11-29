import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Reply } from "@/components/ai/reply";
import { Term } from "@/components/glossary/term";
import { formatMoney } from "@/server/balances";
import { getDb } from "@/server/db";
import { plaidEnv } from "@/server/plaid/client";
import { effectiveStatus, fidelityLink, getProposal, type Check } from "@/server/proposals";
import { DecideProposal } from "@/components/proposals/decide";
import { scopeLabel, when } from "@/components/proposals/format";

export default function ProposalPage({ params }: PageProps<"/proposals/[id]">) {
  return (
    <Suspense fallback={<p className="text-zinc-500">Loading the Proposal…</p>}>
      <ProposalView params={params} />
    </Suspense>
  );
}

const shares = (q: string) => Number(q).toLocaleString("en-US", { maximumFractionDigits: 4 });

async function ProposalView({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  await connection();
  const p = Number.isSafeInteger(id) ? await getProposal(await getDb(), plaidEnv(), id) : null;
  if (!p) notFound();
  const status = effectiveStatus(p);
  const checks = p.checks as Check[];
  return (
    <article className="flex flex-col gap-6">
      <p className="text-sm">
        <Link href="/proposals" className="text-emerald-700 underline dark:text-emerald-400">
          ← Proposals
        </Link>
      </p>
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold">
          <Term name="Proposal" />: {scopeLabel(p.scope)}
        </h1>
        <p className="flex flex-wrap gap-2 text-sm">
          <span
            className={`rounded-full px-2.5 py-0.5 font-medium ${p.kind === "actionable" ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200" : "bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200"}`}
          >
            {p.kind === "actionable" ? <Term name="Actionable proposal">Actionable</Term> : <Term name="Educational proposal">Educational</Term>}
          </span>
          <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 dark:bg-zinc-900">Status: {status}</span>
          <span className="text-zinc-600 dark:text-zinc-400">
            Drafted {when(p.createdAt)} · {status === "expired" ? "Expired" : "Expires"} {when(p.expiresAt)}
          </span>
        </p>
        {p.kind === "educational" && (
          <p className="max-w-2xl text-sm text-zinc-600 dark:text-zinc-400">
            This Proposal is for learning only and can&apos;t receive an Approval: the checks below say why.
          </p>
        )}
      </header>

      {["approved", "filled", "unmatched"].includes(status) && (
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold">
            <Term name="Order ticket">Order tickets</Term>
          </h2>
          <p className="max-w-2xl text-sm text-zinc-600 dark:text-zinc-400">
            Approved {p.decidedAt && when(p.decidedAt)}. Place each Order at Fidelity exactly as below; Leafly matches it to the Fill in a
            later Sync (<Term name="Reconciliation" />).
          </p>
          {status === "unmatched" && (
            <p role="status" className="max-w-2xl text-sm font-medium text-amber-700 dark:text-amber-400">
              <span aria-hidden>⚠ </span>
              <Term name="Unmatched approval" />: no Fill has shown up within 3 trading days of the Approval. Check the Order at Fidelity. If
              it filled, the next Sync matches it.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {p.trades.map((t) => (
              <div key={t.id} className="flex flex-col gap-2 rounded-lg border border-zinc-200 p-4 text-sm dark:border-zinc-800">
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                  <dt className="text-zinc-500">Account</dt>
                  <dd>{t.account}</dd>
                  <dt className="text-zinc-500">
                    <Term name="Ticker symbol" />
                  </dt>
                  <dd className="font-mono font-medium">{t.tickerSymbol}</dd>
                  <dt className="text-zinc-500">Action</dt>
                  <dd className="font-medium">{t.action === "buy" ? "Buy" : "Sell"}</dd>
                  <dt className="text-zinc-500">Quantity</dt>
                  <dd>{shares(t.quantity)} shares</dd>
                  <dt className="text-zinc-500">Order type</dt>
                  <dd>{t.orderType === "limit" ? <Term name="Limit order" /> : "At the end-of-day price (mutual fund)"}</dd>
                  {t.limitPrice && (
                    <>
                      <dt className="text-zinc-500">Limit price</dt>
                      <dd className="tabular-nums">{formatMoney(t.limitPrice)}</dd>
                    </>
                  )}
                  <dt className="text-zinc-500">About</dt>
                  <dd className="tabular-nums">{t.estimatedValue ? formatMoney(t.estimatedValue) : "—"}</dd>
                </dl>
                <a
                  href={fidelityLink(t.accountSubtype, t.securityType)}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="self-start text-emerald-700 underline dark:text-emerald-400"
                >
                  Place it at {fidelityLink(t.accountSubtype, t.securityType).includes("nb.fidelity") ? "Fidelity NetBenefits" : "Fidelity"}
                </a>
                <p className="text-xs">
                  {t.fillDate ? (
                    <span className="text-emerald-700 dark:text-emerald-400">
                      <span aria-hidden>✓ </span>
                      <Term name="Fill">Filled</Term> on {t.fillDate}
                      {t.fillPrice && ` at ${formatMoney(t.fillPrice)}`}
                    </span>
                  ) : status === "unmatched" ? (
                    <span className="font-medium text-amber-700 dark:text-amber-400">
                      <span aria-hidden>⚠ </span>No Fill found yet
                    </span>
                  ) : (
                    <span className="text-zinc-500">Waiting for the Fill to show up in a Sync</span>
                  )}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {status === "proposed" && <DecideProposal id={p.id} canApprove={p.kind === "actionable"} />}

      <section className="flex max-w-2xl flex-col gap-2">
        <h2 className="text-xl font-semibold">Claude&apos;s reasoning</h2>
        <Reply text={p.summary} done />
      </section>

      {(p.ipsCitations as string[]).length > 0 && (
        <section className="flex max-w-2xl flex-col gap-2">
          <h2 className="text-xl font-semibold">
            What it follows in your <Term name="Investment Policy Statement (IPS)">IPS</Term>
          </h2>
          {(p.ipsCitations as string[]).map((c) => (
            <blockquote key={c} className="border-l-4 border-emerald-600 pl-3 text-sm text-zinc-700 dark:text-zinc-300">
              {c}
            </blockquote>
          ))}
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-xl font-semibold">Trades</h2>
        {p.trades.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">No trades.</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-3xl text-left text-sm">
                <thead className="text-zinc-500">
                  <tr>
                    <th className="py-1 pr-3 font-medium">Trade</th>
                    <th className="py-1 pr-3 font-medium">
                      <Term name="Account" />
                    </th>
                    <th className="py-1 pr-3 text-right font-medium">Order</th>
                    <th className="py-1 pr-3 text-right font-medium">About</th>
                    <th className="py-1 font-medium">Quote</th>
                  </tr>
                </thead>
                <tbody>
                  {p.trades.map((t) => (
                    <tr key={t.id} className="border-t border-zinc-100 align-top dark:border-zinc-800">
                      <td className="py-2 pr-3">
                        <span className="font-medium">{t.action === "buy" ? "Buy" : "Sell"}</span> {shares(t.quantity)}{" "}
                        <span className="font-mono font-medium">{t.tickerSymbol}</span>
                        <span className="block text-zinc-600 dark:text-zinc-400">{t.name}</span>
                        <span className="block text-xs text-zinc-500">{t.reason}</span>
                        {t.problem && (
                          <span className="block text-xs font-medium text-amber-700 dark:text-amber-400">
                            <span aria-hidden>⚠ </span>
                            {t.problem}
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-zinc-600 dark:text-zinc-400">{t.account}</td>
                      <td className="py-2 pr-3 text-right whitespace-nowrap">
                        {t.orderType === "limit" ? (
                          <>
                            <Term name="Limit order">Limit</Term> {t.limitPrice ? formatMoney(t.limitPrice) : "—"}
                          </>
                        ) : (
                          "End-of-day price"
                        )}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">{t.estimatedValue ? formatMoney(t.estimatedValue) : "—"}</td>
                      <td className="py-2 text-xs text-zinc-600 dark:text-zinc-400">
                        {t.quotePrice ? (
                          <>
                            {formatMoney(t.quotePrice)}{" "}
                            {t.quoteSource === "finnhub" ? `from Finnhub, ${when(t.quoteTakenAt!)}` : `last close${t.quoteAsOf ? ` on ${t.quoteAsOf}` : ""}`}
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-zinc-500">Limit prices are set 0.5% beyond the quote, so a small move in the price doesn&apos;t stop the Order filling.</p>
          </>
        )}
      </section>

      <section className="flex max-w-2xl flex-col gap-2">
        <h2 className="text-xl font-semibold">Leafly&apos;s checks</h2>
        <ul className="flex flex-col gap-1 text-sm">
          {checks.map((c) => (
            <li key={c.message} className={c.ok ? "text-zinc-700 dark:text-zinc-300" : "font-medium text-amber-700 dark:text-amber-400"}>
              <span aria-hidden>{c.ok ? "✓ " : "⚠ "}</span>
              <span className="sr-only">{c.ok ? "Passed: " : "Failed: "}</span>
              {c.message}
            </li>
          ))}
        </ul>
      </section>
    </article>
  );
}
