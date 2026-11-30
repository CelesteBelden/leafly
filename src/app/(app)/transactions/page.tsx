import Form from "next/form";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Term } from "@/components/glossary/term";
import { CategoryEditor } from "@/components/transactions/category-editor";
import { RuleSuggestions } from "@/components/transactions/rule-suggestions";
import { formatMoney } from "@/server/balances";
import { CategoryError, categoryNames, loadRules, type Rule } from "@/server/categories";
import { getDb } from "@/server/db";
import { plaidEnv, PlaidConfigError } from "@/server/plaid/client";
import { pendingSuggestions } from "@/server/rule-suggestions";
import {
  listTransactions,
  parseFilters,
  transactionFilterOptions,
  type TransactionFilters,
} from "@/server/transactions";

export default function TransactionsPage({ searchParams }: PageProps<"/transactions">) {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-3xl font-semibold">
        <Term name="Transaction">Transactions</Term>
      </h1>
      <Suspense fallback={<p className="text-zinc-500">Loading Transactions…</p>}>
        <TransactionList searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const field = "rounded border border-zinc-300 bg-transparent px-2 py-1 dark:border-zinc-700";

/** The current filters as a URL, with `over` applied; page resets unless given. */
function hrefWith(f: TransactionFilters, over: Partial<TransactionFilters>) {
  const m = { ...f, page: 1, ...over };
  const p = new URLSearchParams();
  if (m.accountId) p.set("account", m.accountId);
  if (m.category) p.set("category", m.category);
  if (m.from) p.set("from", m.from);
  if (m.to) p.set("to", m.to);
  if (m.q) p.set("q", m.q);
  if (m.showRemoved) p.set("removed", "1");
  if (m.page > 1) p.set("page", String(m.page));
  const s = p.toString();
  return s ? `/transactions?${s}` : "/transactions";
}

async function TransactionList({ searchParams }: { searchParams: PageProps<"/transactions">["searchParams"] }) {
  // searchParams alone doesn't stop partial prefetching from prerendering this; the data is per request.
  await connection();
  const f = parseFilters(await searchParams);
  let env: string;
  try {
    env = plaidEnv();
  } catch (e) {
    if (e instanceof PlaidConfigError) return <p role="alert" className="text-red-700 dark:text-red-400">{e.message}</p>;
    throw e;
  }
  const db = await getDb();
  let rules: Rule[] = [];
  let rulesError: string | undefined;
  try {
    rules = await loadRules();
  } catch (e) {
    if (!(e instanceof CategoryError)) throw e;
    rulesError = e.message;
  }
  const [options, { rows, hasMore }, names, suggestions] = await Promise.all([
    transactionFilterOptions(db, env),
    listTransactions(db, env, f),
    categoryNames(db, rules),
    pendingSuggestions(db, env),
  ]);
  if (options.accounts.length === 0) {
    return (
      <p className="text-zinc-600 dark:text-zinc-400">
        No <Term name="Account">Accounts</Term> yet.{" "}
        <Link href="/settings/connections" className="text-emerald-700 underline dark:text-emerald-400">
          Add a Connection
        </Link>{" "}
        to see Transactions here.
      </p>
    );
  }

  const ruleTerm = <Term name="Categorization rule" />;
  return (
    <>
      {rulesError && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {rulesError} Until then, Categorization rules aren&apos;t applied to new Transactions.
        </p>
      )}
      <RuleSuggestions pending={suggestions} rulesTerm={<Term name="Categorization rule">Categorization rules</Term>} />

      <datalist id="category-names">
        {names.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      {/* Keyed by the filters so "Clear" and pagination reset what the inputs show. */}
      <Form key={hrefWith(f, {})} action="/transactions" className="flex flex-wrap items-end gap-3 text-sm">
        <label className="flex flex-col gap-1">
          Search
          <input name="q" type="search" defaultValue={f.q} placeholder="Merchant or description" className={field} />
        </label>
        <label className="flex flex-col gap-1">
          <Term name="Account" />
          <select name="account" defaultValue={f.accountId ?? ""} className={field}>
            <option value="">All Accounts</option>
            {options.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.institutionName} · {a.name}
                {a.mask ? ` ••${a.mask}` : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <Term name="Category" />
          <select name="category" defaultValue={f.category ?? ""} className={field}>
            <option value="">All Categories</option>
            {options.categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          From
          <input name="from" type="date" defaultValue={f.from} className={field} />
        </label>
        <label className="flex flex-col gap-1">
          To
          <input name="to" type="date" defaultValue={f.to} className={field} />
        </label>
        <label className="flex items-center gap-2 py-1">
          <input name="removed" type="checkbox" value="1" defaultChecked={f.showRemoved} />
          <span>
            Show <Term name="Removed transaction">Removed transactions</Term>
          </span>
        </label>
        <button type="submit" className="rounded bg-emerald-700 px-3 py-1 text-white hover:bg-emerald-800">
          Apply
        </button>
        <Link href="/transactions" className="py-1 text-zinc-600 underline dark:text-zinc-400">
          Clear
        </Link>
      </Form>

      {rows.length === 0 ? (
        <p className="text-zinc-600 dark:text-zinc-400">No Transactions match these filters.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-2xl text-left text-sm">
            <thead className="text-zinc-500">
              <tr>
                <th className="py-1 pr-4 font-medium">Date</th>
                <th className="py-1 pr-4 font-medium">Description</th>
                <th className="py-1 pr-4 font-medium">
                  <Term name="Account" />
                </th>
                <th className="py-1 pr-4 font-medium">
                  <Term name="Category" />
                </th>
                <th className="py-1 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => {
                // Plaid's sign: positive is money leaving the Account. Show money arriving as +.
                const amount = -Number(t.amount);
                return (
                  <tr
                    key={t.id}
                    className={`border-t border-zinc-100 dark:border-zinc-800 ${t.removedAt ? "text-zinc-400 line-through" : ""}`}
                  >
                    <td className="py-2 pr-4 whitespace-nowrap tabular-nums">{t.date}</td>
                    <td className="py-2 pr-4">
                      {t.merchantName ?? t.name}
                      {t.merchantName && t.merchantName !== t.name && (
                        <span className="block text-xs text-zinc-500">{t.name}</span>
                      )}
                      {t.pending && (
                        <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900 no-underline dark:bg-amber-900/40 dark:text-amber-200">
                          <Term name="Pending transaction">Pending</Term>
                        </span>
                      )}
                      {t.removedAt && (
                        <span className="ml-2 rounded bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                          <Term name="Removed transaction">Removed</Term>
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-4 text-zinc-600 dark:text-zinc-400">
                      {t.accountName}
                      {t.accountMask && <span className="ml-1 font-mono text-zinc-500">••{t.accountMask}</span>}
                    </td>
                    <td className="py-2 pr-4 align-top text-zinc-600 dark:text-zinc-400">
                      <CategoryEditor
                        id={t.id}
                        category={t.category}
                        suggestion={t.merchantName ?? t.name}
                        listId="category-names"
                        ruleTerm={ruleTerm}
                      />
                    </td>
                    <td
                      className={`py-2 text-right whitespace-nowrap tabular-nums ${amount > 0 ? "text-emerald-700 dark:text-emerald-400" : ""}`}
                    >
                      {amount > 0 ? "+" : ""}
                      {formatMoney(amount, t.isoCurrencyCode)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <nav aria-label="Pages" className="flex gap-4 text-sm">
        {f.page > 1 && (
          <Link href={hrefWith(f, { page: f.page - 1 })} className="text-emerald-700 underline dark:text-emerald-400">
            ← Newer
          </Link>
        )}
        {hasMore && (
          <Link href={hrefWith(f, { page: f.page + 1 })} className="text-emerald-700 underline dark:text-emerald-400">
            Older →
          </Link>
        )}
      </nav>
    </>
  );
}
