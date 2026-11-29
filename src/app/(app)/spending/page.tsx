import Form from "next/form";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ColumnChart, type Column } from "@/components/charts/column-chart";
import { Term } from "@/components/glossary/term";
import { BudgetForm } from "@/components/budgets/budget-form";
import { Tile } from "@/components/tile";
import { formatMoney, formatMoneyTile } from "@/server/balances";
import { budgetProgress, listBudgets } from "@/server/budgets";
import { categoryNames, loadRules } from "@/server/categories";
import { getDb } from "@/server/db";
import { plaidEnv, PlaidConfigError } from "@/server/plaid/client";
import { monthLabel, monthlySpending, monthRange, type MonthSummary } from "@/server/spending";
import { removeBudgetAction } from "./actions";

export default function SpendingPage({ searchParams }: PageProps<"/spending">) {
  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-3xl font-semibold">Spending</h1>
      <Suspense fallback={<p className="text-zinc-500">Loading spending…</p>}>
        <SpendingView searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const field = "rounded border border-zinc-300 bg-transparent px-2 py-1 dark:border-zinc-700";

/** Columns for a monthly chart; January shows its year so a long history stays readable. */
const columnsOf = (months: MonthSummary[], value: (m: MonthSummary) => number): Column[] =>
  months.map((m) => ({
    key: m.month,
    short: m.month.endsWith("-01") ? m.month.slice(0, 4) : monthLabel(m.month, true),
    long: monthLabel(m.month),
    value: value(m),
    href: `/spending?month=${m.month}`,
  }));

async function SpendingView({ searchParams }: { searchParams: PageProps<"/spending">["searchParams"] }) {
  await connection();
  const requested = (await searchParams).month;
  let env: string;
  try {
    env = plaidEnv();
  } catch (e) {
    if (e instanceof PlaidConfigError) return <p role="alert" className="text-red-700 dark:text-red-400">{e.message}</p>;
    throw e;
  }
  const months = await monthlySpending(await getDb(), env);
  if (months.length === 0) {
    return (
      <p className="text-zinc-600 dark:text-zinc-400">
        No <Term name="Transaction">Transactions</Term> from bank or credit card <Term name="Account">Accounts</Term> yet.{" "}
        <Link href="/connections" className="text-emerald-700 underline dark:text-emerald-400">
          Add a Connection
        </Link>{" "}
        to see your spending.
      </p>
    );
  }
  const m = months.find((x) => x.month === requested) ?? months.at(-1)!;
  const range = monthRange(m.month);
  const top = m.categories[0]?.amount ?? 0;

  return (
    <>
      <Form key={m.month} action="/spending" className="flex flex-wrap items-end gap-3 text-sm">
        <label className="flex flex-col gap-1">
          Month
          <select name="month" defaultValue={m.month} className={field}>
            {[...months].reverse().map((x) => (
              <option key={x.month} value={x.month}>
                {monthLabel(x.month)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="rounded bg-emerald-700 px-3 py-1 text-white hover:bg-emerald-800">
          Show
        </button>
      </Form>

      <section aria-label={`Totals for ${monthLabel(m.month)}`} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Tile label="Spending" value={formatMoneyTile(m.spending)} note={monthLabel(m.month)} />
        <Tile label="Income" value={formatMoneyTile(m.income)} note="All money in, including refunds" />
        <Tile
          label={<Term name="Cash flow" />}
          value={`${m.cashFlow > 0 ? "+" : ""}${formatMoneyTile(m.cashFlow)}`}
          note={m.cashFlow >= 0 ? "Income minus spending: you kept money" : "Income minus spending: you spent more than came in"}
        />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">
          Spending by <Term name="Category" /> in {monthLabel(m.month)}
        </h2>
        {m.categories.length === 0 ? (
          <p className="text-zinc-600 dark:text-zinc-400">No spending this month.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {m.categories.map((c) => (
              <li key={c.category}>
                <Link
                  href={`/transactions?category=${encodeURIComponent(c.category)}&from=${range.from}&to=${range.to}`}
                  className="group grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 rounded outline-offset-2 sm:grid-cols-[minmax(0,12rem)_1fr_auto]"
                >
                  <span className="truncate group-hover:underline" title={c.category}>
                    {c.category}
                  </span>
                  <span className="h-4" aria-hidden>
                    <span
                      className="block h-full rounded-r-sm bg-viz-series group-hover:brightness-110"
                      style={{ width: `${Math.max((c.amount / top) * 100, 0.5)}%` }}
                    />
                  </span>
                  <span className="text-right tabular-nums">{formatMoney(c.amount)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Budgets month={m} env={env} />

      <section className="flex flex-col gap-6">
        <h2 className="text-xl font-semibold">Each month</h2>
        <figure className="flex flex-col gap-2">
          <figcaption className="text-sm font-medium">Spending</figcaption>
          <ColumnChart columns={columnsOf(months, (x) => x.spending)} series="Spending" selected={m.month} />
        </figure>
        <figure className="flex flex-col gap-2">
          <figcaption className="text-sm font-medium">
            <Term name="Cash flow" />{" "}
            <span className="font-normal text-zinc-500">above the line: money kept · below: spent more than came in</span>
          </figcaption>
          <ColumnChart columns={columnsOf(months, (x) => x.cashFlow)} series="Cash flow" selected={m.month} diverging />
        </figure>
        <details className="text-sm">
          <summary className="cursor-pointer text-zinc-600 underline dark:text-zinc-400">Show as a table</summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-md text-left">
              <thead className="text-zinc-500">
                <tr>
                  <th className="py-1 pr-4 font-medium">Month</th>
                  <th className="py-1 pr-4 text-right font-medium">Income</th>
                  <th className="py-1 pr-4 text-right font-medium">Spending</th>
                  <th className="py-1 text-right font-medium">
                    <Term name="Cash flow" />
                  </th>
                </tr>
              </thead>
              <tbody>
                {[...months].reverse().map((x) => (
                  <tr key={x.month} className="border-t border-zinc-100 tabular-nums dark:border-zinc-800">
                    <td className="py-1 pr-4">{monthLabel(x.month)}</td>
                    <td className="py-1 pr-4 text-right">{formatMoney(x.income)}</td>
                    <td className="py-1 pr-4 text-right">{formatMoney(x.spending)}</td>
                    <td className="py-1 text-right">{formatMoney(x.cashFlow)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>

      <p className="text-xs text-zinc-500">
        From bank and credit card <Term name="Account">Accounts</Term>. Transfers between your Accounts and credit card
        payments are left out, since the card&apos;s own Transactions already count that spending. Re-categorise a
        Transaction to change where it counts.
      </p>
    </>
  );
}

/** Each Budget's progress in the selected month, and the form to set one. */
async function Budgets({ month, env }: { month: MonthSummary; env: string }) {
  const db = await getDb();
  const [list, names] = await Promise.all([listBudgets(db, env), categoryNames(db, await loadRules().catch(() => []))]);
  const rows = budgetProgress(month, list);
  const total = rows.reduce((t, r) => t + r.monthly, 0);
  const spent = rows.reduce((t, r) => t + r.spent, 0);
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold">
        <Term name="Budget">Budgets</Term> in {monthLabel(month.month)}
      </h2>
      {rows.length === 0 ? (
        <p className="max-w-2xl text-sm text-zinc-600 dark:text-zinc-400">
          No Budgets yet. A Budget is a monthly limit for a Category; set one below and its progress shows here each month.
        </p>
      ) : (
        <>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {formatMoney(spent)} of {formatMoney(total)} budgeted across {rows.length} {rows.length === 1 ? "Category" : "Categories"}.
          </p>
          <ul className="flex max-w-3xl flex-col gap-3 text-sm">
            {rows.map((r) => (
              <li key={r.category} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,12rem)_1fr_auto]">
                <span className="truncate" title={r.category}>
                  {r.category}
                </span>
                <span
                  role="progressbar"
                  aria-label={`${r.category} Budget used`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(Math.min(r.spent / r.monthly, 1) * 100)}
                  className="h-3 overflow-hidden rounded-sm bg-viz-grid"
                >
                  <span
                    className={`block h-full rounded-r-sm ${r.over ? "bg-amber-500" : "bg-viz-series"}`}
                    style={{ width: `${Math.min(r.spent / r.monthly, 1) * 100}%` }}
                  />
                </span>
                <span className="text-right tabular-nums">
                  {formatMoney(r.spent)} of {formatMoney(r.monthly)}
                </span>
                <span className="col-start-2 text-xs">
                  {r.over ? (
                    <span className="font-medium text-amber-700 dark:text-amber-400">
                      <span aria-hidden>⚠ </span>Over by {formatMoney(-r.left)}
                    </span>
                  ) : (
                    <span className="text-zinc-500">{formatMoney(r.left)} left</span>
                  )}
                </span>
                <form action={removeBudgetAction} className="col-start-3 text-right">
                  <input type="hidden" name="category" value={r.category} />
                  <button type="submit" className="text-xs text-zinc-500 underline hover:text-zinc-900 dark:hover:text-zinc-100" aria-label={`Remove the ${r.category} Budget`}>
                    Remove
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </>
      )}
      <BudgetForm categories={names} />
    </section>
  );
}
