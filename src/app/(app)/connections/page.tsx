import { connection } from "next/server";
import { Suspense } from "react";
import { AddConnection } from "@/components/connections/add-connection";
import { RemoveConnection } from "@/components/connections/remove-connection";
import { listConnections } from "@/server/connections";
import { getDb } from "@/server/db";
import { plaidEnv } from "@/server/plaid/client";

export default function ConnectionsPage() {
  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold">Connections</h1>
        <p className="max-w-2xl text-zinc-600 dark:text-zinc-400">
          A Connection links Leafly to one Institution, such as a bank or brokerage, and syncs all of its Accounts.
        </p>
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

async function ConnectionList() {
  await connection();
  const list = await listConnections(await getDb());
  const env = plaidEnv();
  return (
    <section className="flex flex-col gap-6">
      {env === "sandbox" && (
        <p className="w-fit rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          Plaid Sandbox: Connections use test data. In Plaid Link, pick any Institution and log in with{" "}
          <code>user_good</code> / <code>pass_good</code>.
        </p>
      )}
      {list.length === 0 && <p className="text-zinc-600 dark:text-zinc-400">No Connections yet.</p>}
      {list.map((c) => (
        <article key={c.id} className="flex flex-col gap-3 rounded-lg border border-zinc-200 p-5 dark:border-zinc-800">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold">{c.institutionName}</h2>
            <span className="text-xs text-zinc-500">
              {c.kind === "investment" ? "Investments" : "Bank"} · connected {c.createdAt.toLocaleDateString()}
            </span>
          </div>
          {c.accounts.length === 0 ? (
            <p className="text-sm text-zinc-500">No Accounts fetched yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[32rem] text-left text-sm">
                <thead className="text-zinc-500">
                  <tr>
                    <th className="py-1 pr-4 font-medium">Account</th>
                    <th className="py-1 pr-4 font-medium">Type</th>
                    <th className="py-1 pr-4 text-right font-medium">Current balance</th>
                    <th className="py-1 text-right font-medium">Available balance</th>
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
          <RemoveConnection connectionId={c.id} institutionName={c.institutionName} />
        </article>
      ))}
    </section>
  );
}
