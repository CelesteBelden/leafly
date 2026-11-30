import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { AddConnection } from "@/components/connections/add-connection";
import { RemoveConnection } from "@/components/connections/remove-connection";
import { listConnections } from "@/server/connections";
import { PlaidEnvNotice } from "@/components/connections/plaid-env-notice";
import { SyncButton } from "@/components/connections/sync-button";
import { Term } from "@/components/glossary/term";
import { getDb } from "@/server/db";
import { recentTransactions, transactionCounts } from "@/server/sync";
import { listHoldings } from "@/server/sync/investments";
import { HoldingsTable } from "@/components/connections/holdings-table";
import { ConnectionHealth } from "@/components/connections/connection-health";
import { consentExpiresSoon } from "@/server/sync/health";

export default function ConnectionsPage() {
  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-col gap-2">
        <p className="text-sm">
          <Link href="/settings" className="text-emerald-700 underline dark:text-emerald-400">
            ← Settings
          </Link>
        </p>
        <h1 className="text-3xl font-semibold">Connections</h1>
        <p className="max-w-2xl text-zinc-600 dark:text-zinc-400">
          A <Term name="Connection" /> links Leafly to one <Term name="Institution" />, such as a bank or brokerage,
          and keeps all of its <Term name="Account">Accounts</Term> in <Term name="Sync" />.
        </p>
        <SyncButton />
      </header>
      <Suspense fallback={<p className="text-zinc-500">Loading Connections…</p>}>
        <ConnectionList />
      </Suspense>
      <section className="flex max-w-md flex-col gap-4">
        <h2 className="text-xl font-semibold">Add a Connection</h2>
        <AddConnection />
      </section>
    </div>
  );
}

const money = (v: string | null, currency: string | null) =>
  v === null ? "—" : Number(v).toLocaleString("en-US", { style: "currency", currency: currency ?? "USD" });

/** Plaid's amounts are positive for money out; show money out as −, money in as +. */
function TransactionAmount({ amount, currency }: { amount: string; currency: string | null }) {
  const n = Number(amount);
  const text = Math.abs(n).toLocaleString("en-US", { style: "currency", currency: currency ?? "USD" });
  return n > 0 ? (
    <span className="tabular-nums">−{text}</span>
  ) : (
    <span className="tabular-nums text-emerald-700 dark:text-emerald-400">+{text}</span>
  );
}

async function ConnectionList() {
  await connection();
  const db = await getDb();
  const list = await listConnections(db);
  const counts = await transactionCounts(db);
  const recent = new Map(await Promise.all(list.map(async (c) => [c.id, await recentTransactions(db, c.id)] as const)));
  const held = new Map(
    await Promise.all(
      list.filter((c) => c.kind === "investment").map(async (c) => [c.id, await listHoldings(db, c.id)] as const),
    ),
  );
  return (
    <section className="flex flex-col gap-6">
      <PlaidEnvNotice />
      {list.length === 0 && <p className="text-zinc-600 dark:text-zinc-400">No Connections yet.</p>}
      {list.map((c) => (
        <article key={c.id} className="flex flex-col gap-3 rounded-lg border border-zinc-200 p-5 dark:border-zinc-800">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold">{c.institutionName}</h2>
            <span className="text-xs text-zinc-500">
              {c.plaidEnv === "production" ? "Production" : "Sandbox (test data)"} ·{" "}
              {c.kind === "investment" ? "Investments" : "Bank"} · connected {c.createdAt.toLocaleDateString()}
            </span>
          </div>
          <ConnectionHealth
            connectionId={c.id}
            institutionName={c.institutionName}
            health={c.health}
            lastError={c.lastError}
            consecutiveFailures={c.consecutiveFailures}
            consentExpiresAt={c.consentExpiresAt?.toISOString() ?? null}
            consentExpiresSoon={consentExpiresSoon(c.consentExpiresAt)}
          />
          {c.accounts.length === 0 ? (
            <p className="text-sm text-zinc-500">No Accounts fetched yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[32rem] text-left text-sm">
                <thead className="text-zinc-500">
                  <tr>
                    <th className="py-1 pr-4 font-medium"><Term name="Account" /></th>
                    <th className="py-1 pr-4 font-medium">Type</th>
                    <th className="py-1 pr-4 text-right font-medium"><Term name="Current balance" /></th>
                    <th className="py-1 text-right font-medium"><Term name="Available balance" /></th>
                  </tr>
                </thead>
                <tbody>
                  {c.accounts.map((a) => (
                    <tr key={a.id} className="border-t border-zinc-100 dark:border-zinc-800">
                      <td className="py-2 pr-4">
                        {a.name}
                        {a.mask && <span className="ml-2 font-mono text-zinc-500">••{a.mask}</span>}
                      </td>
                      <td className="py-2 pr-4 text-zinc-600 dark:text-zinc-400">{a.subtype ?? a.type}</td>
                      <td className="py-2 pr-4 text-right tabular-nums">{money(a.currentBalance, a.isoCurrencyCode)}</td>
                      <td className="py-2 text-right tabular-nums">{money(a.availableBalance, a.isoCurrencyCode)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {held.has(c.id) && <HoldingsTable list={held.get(c.id)!} />}
          <div className="flex flex-col gap-2">
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              {counts.get(c.id) ?? 0} <Term name="Transaction">Transactions</Term> ·{" "}
              {c.lastSyncedAt ? `last synced ${c.lastSyncedAt.toLocaleString()}` : "not synced yet"}
            </p>
            {(recent.get(c.id)?.length ?? 0) > 0 && (
              <ul className="flex flex-col divide-y divide-zinc-100 text-sm dark:divide-zinc-800">
                {recent.get(c.id)!.map((t) => (
                  <li key={t.id} className="flex items-baseline justify-between gap-4 py-1.5">
                    <span className="flex min-w-0 items-baseline gap-3">
                      <span className="shrink-0 font-mono text-xs text-zinc-500">{t.date}</span>
                      <span className="truncate">{t.merchantName ?? t.name}</span>
                      {t.pending && (
                        <span className="shrink-0 rounded bg-zinc-100 px-1.5 text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                          <Term name="Pending transaction">Pending</Term>
                        </span>
                      )}
                    </span>
                    <TransactionAmount amount={t.amount} currency={t.isoCurrencyCode} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <RemoveConnection connectionId={c.id} institutionName={c.institutionName} />
        </article>
      ))}
    </section>
  );
}
