import { connection } from "next/server";
import { Suspense } from "react";
import { TrendChart } from "@/components/charts/trend-chart";
import { Term } from "@/components/glossary/term";
import { GoalEditor } from "@/components/goals/goal-editor";
import { AddGoalDialog } from "@/components/goals/add-goal-dialog";
import type { MeasureOption } from "@/components/goals/goal-form";
import { GoalSuggestion } from "@/components/goals/suggestion-card";
import { getDb } from "@/server/db";
import { accountsByKind, formatMeasure, listGoals, loadFacts, MEASURE_KEYS, MEASURES, spendingCategories, suggestionCard, type GoalView } from "@/server/goals";
import { plaidEnv, PlaidConfigError } from "@/server/plaid/client";

export default function GoalsPage() {
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">
          <Term name="Goal">Goals</Term>
        </h1>
        <Suspense fallback={null}>
          <AddGoal />
        </Suspense>
      </div>
      <p className="-mt-4 max-w-2xl text-zinc-600 dark:text-zinc-400">
        Each Goal measures one thing from your synced data, such as the balance of a savings Account, what you owe on a card, your <Term name="Emergency fund" /> or your{" "}
        <Term name="Savings rate" />. Leafly records its progress after every Sync. Open Ask Claude on this page to work a Goal out from your own numbers; Claude submits it as a{" "}
        <Term name="Suggested goal" />, and only your Accept starts tracking it.
      </p>
      <Suspense fallback={<p className="text-zinc-500">Loading Goals…</p>}>
        <GoalsView />
      </Suspense>
    </div>
  );
}

const longDate = (d: string | Date) =>
  (typeof d === "string" ? new Date(`${d}T12:00:00`) : d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

const UNIT_LABEL = { money: "($)", months: "(months)", percent: "(%)" };

/** The Add Goal button and its dialog, with the Accounts and Categories the form offers. */
async function AddGoal() {
  await connection();
  let env: string;
  try {
    env = plaidEnv();
  } catch (e) {
    if (e instanceof PlaidConfigError) return null; // GoalsView shows the problem
    throw e;
  }
  const facts = await loadFacts(await getDb(), env);
  const measures: MeasureOption[] = MEASURE_KEYS.map((key) => ({ key, ...MEASURES[key] }));
  return <AddGoalDialog measures={measures} accounts={accountsByKind(facts)} categories={spendingCategories(facts)} />;
}

async function GoalsView() {
  await connection();
  let env: string;
  try {
    env = plaidEnv();
  } catch (e) {
    if (e instanceof PlaidConfigError) return <p role="alert" className="text-red-700 dark:text-red-400">{e.message}</p>;
    throw e;
  }
  const db = await getDb();
  const now = new Date();
  const facts = await loadFacts(db, env, now);
  const list = await listGoals(db, env, now, facts);
  const suggested = list.filter((g) => g.status === "suggested");
  const tracking = list.filter((g) => g.status === "active" && !g.progress.reached);
  const reached = list.filter((g) => g.status === "active" && g.progress.reached);

  return (
    <>
      {suggested.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold">
            <Term name="Suggested goal">Suggested goals</Term>
          </h2>
          <div className="grid gap-3 md:grid-cols-2">
            {suggested.map((g) => (
              <GoalSuggestion key={g.id} card={suggestionCard(g)} />
            ))}
          </div>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Tracking</h2>
        {tracking.length === 0 ? (
          <p className="text-zinc-600 dark:text-zinc-400">No Goals being tracked yet. Add one, or ask Claude to work one out with you.</p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {tracking.map((g) => (
              <GoalCard key={g.id} g={g} />
            ))}
          </div>
        )}
      </section>

      {reached.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold">Reached</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {reached.map((g) => (
              <GoalCard key={g.id} g={g} />
            ))}
          </div>
        </section>
      )}

    </>
  );
}

function GoalCard({ g }: { g: GoalView }) {
  const p = g.progress;
  const pct = p.fraction === null ? null : Math.round(p.fraction * 100);
  const fmt = (v: number | null) => formatMeasure(g.measure, v);
  const status = p.reached
    ? `Reached${g.achievedAt ? ` on ${longDate(g.achievedAt)}` : ""}`
    : p.pastTargetDate
      ? "Past its Target date"
      : p.onTrack === true
        ? "On track"
        : p.onTrack === false
          ? "Behind"
          : null;
  return (
    <article aria-label={g.name} className="flex flex-col gap-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-lg font-semibold">{g.name}</h3>
        {status && (
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium ${
              p.reached || p.onTrack ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-200" : "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200"
            }`}
          >
            {status}
          </span>
        )}
      </div>
      <p className="-mt-2 text-sm text-zinc-600 dark:text-zinc-400">{g.description}</p>

      <div className="flex flex-col gap-1">
        <p>
          <span className="text-2xl font-semibold">{fmt(p.value)}</span> <span className="text-zinc-600 dark:text-zinc-400">now · target {fmt(g.target)}</span>
        </p>
        {pct !== null && (
          <div role="progressbar" aria-label={`${g.name} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-2 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
            <div className={`h-full rounded-full ${p.reached || p.onTrack !== false ? "bg-emerald-600" : "bg-amber-500"}`} style={{ width: `${pct}%` }} />
          </div>
        )}
        <p className="text-xs text-zinc-500">
          {pct !== null && `${pct}% of the way · `}started at {fmt(g.startValue)}
          {g.startedAt && ` on ${longDate(g.startedAt)}`}
          {g.targetDate && (
            <>
              {" "}
              · <Term name="Target date" /> {longDate(g.targetDate)}
            </>
          )}
        </p>
        {p.perMonth !== null && (
          <p className="text-sm">
            {g.direction === "down" ? "Paying down" : "Adding"} about {formatMeasure("balance", p.perMonth)} a month would reach it by the Target date.
          </p>
        )}
      </div>

      {g.unit === "money" && g.history.length >= 2 && <TrendChart points={g.history} name={g.measureLabel} color="var(--viz-series)" />}

      {g.reason && (
        <details className="text-sm">
          <summary className="cursor-pointer text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100">
            Why this Goal{g.source === "claude" ? " (from Claude)" : ""}
          </summary>
          <p className="mt-1 whitespace-pre-wrap text-zinc-700 dark:text-zinc-300">{g.reason}</p>
        </details>
      )}
      <GoalEditor id={g.id} name={g.name} target={g.target} targetDate={g.targetDate} unitLabel={UNIT_LABEL[g.unit]} />
    </article>
  );
}
