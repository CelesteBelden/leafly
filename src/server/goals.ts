import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { formatMoney } from "./balances";
import type { Db } from "./db";
import { accounts, connections, goalProgress, goals, holdings } from "./db/schema";
import { localDate } from "./net-worth";
import { monthlySpending, type MonthSummary } from "./spending";

/**
 * Goals (GLOSSARY.md): a target for one measure Leafly computes from synced data. Claude may
 * only add a Suggested goal, which the owner accepts or rejects (docs/adr/0011); everything
 * Claude sends is checked here before it's stored.
 */

export class GoalError extends Error {}

type Unit = "money" | "months" | "percent";
type AccountKind = "assets" | "liabilities" | "cash";

type MeasureDef = {
  label: string;
  unit: Unit;
  /** "up": reached at or above the target; "down": at or below it. */
  direction: "up" | "down";
  /** The Accounts it can use; `required` when it needs at least one. */
  accounts?: { kind: AccountKind; required: boolean };
  category?: true;
  /** Averaged over this many full months by default; the owner or Claude may choose 1 to 12. */
  months?: number;
  /** For Claude's tool description. */
  help: string;
};

export const MEASURES = {
  balance: {
    label: "Balance",
    unit: "money",
    direction: "up",
    accounts: { kind: "assets", required: true },
    help: "the total Current balance of chosen bank or investment Accounts (for saving up)",
  },
  debt: {
    label: "Amount owed",
    unit: "money",
    direction: "down",
    accounts: { kind: "liabilities", required: true },
    help: "the total owed on chosen credit card or loan Accounts (for paying down; a target of 0 pays it off)",
  },
  net_worth: { label: "Net worth", unit: "money", direction: "up", help: "Net worth across every Account" },
  portfolio_value: { label: "Portfolio value", unit: "money", direction: "up", help: "the total value of every Holding" },
  emergency_fund: {
    label: "Emergency fund",
    unit: "months",
    direction: "up",
    accounts: { kind: "cash", required: false },
    months: 6,
    help: "how many months of average spending the cash in chosen bank Accounts would cover (every bank Account if none are chosen)",
  },
  cash_flow: { label: "Cash flow", unit: "money", direction: "up", months: 3, help: "average monthly Cash flow (income minus spending)" },
  savings_rate: { label: "Savings rate", unit: "percent", direction: "up", months: 3, help: "Cash flow as a percentage of income" },
  category_spending: {
    label: "Spending in a Category",
    unit: "money",
    direction: "down",
    category: true,
    months: 3,
    help: "average monthly spending in one Category",
  },
} satisfies Record<string, MeasureDef>;

export type Measure = keyof typeof MEASURES;
export const MEASURE_KEYS = Object.keys(MEASURES) as [Measure, ...Measure[]];
const def = (m: Measure): MeasureDef => MEASURES[m];

/** What a Goal measures, once checked. */
export type GoalSpec = { measure: Measure; accountIds: string[]; category: string | null; months: number | null };

export type FactAccount = { id: string; name: string; type: string; currentBalance: number | null };

/** Everything a measure is computed from, loaded once. */
export type Facts = { accounts: FactAccount[]; portfolioValue: number; months: MonthSummary[]; today: string };

export async function loadFacts(db: Db, env: string, now = new Date()): Promise<Facts> {
  const live = and(eq(connections.plaidEnv, env), isNull(connections.removedAt));
  const list = await db
    .select({ id: accounts.id, name: accounts.name, type: accounts.type, currentBalance: accounts.currentBalance })
    .from(accounts)
    .innerJoin(connections, eq(connections.id, accounts.connectionId))
    .where(live)
    .orderBy(asc(accounts.name));
  const [{ total }] = await db
    .select({ total: sql<string | null>`sum(${holdings.institutionValue})` })
    .from(holdings)
    .innerJoin(connections, eq(connections.id, holdings.connectionId))
    .where(and(live, isNull(holdings.removedAt)));
  return {
    accounts: list.map((a) => ({ ...a, currentBalance: a.currentBalance === null ? null : Number(a.currentBalance) })),
    portfolioValue: Number(total ?? 0),
    months: await monthlySpending(db, env),
    today: localDate(now),
  };
}

const isLiabilityType = (t: string) => t === "credit" || t === "loan";
const fits = (kind: AccountKind, type: string) =>
  kind === "liabilities" ? isLiabilityType(type) : kind === "cash" ? type === "depository" : !isLiabilityType(type);

/** The Accounts each kind of measure can use, for the owner's form. */
export function accountsByKind(facts: Facts): Record<AccountKind, { id: string; name: string }[]> {
  const pick = (kind: AccountKind) => facts.accounts.filter((a) => fits(kind, a.type)).map(({ id, name }) => ({ id, name }));
  return { assets: pick("assets"), liabilities: pick("liabilities"), cash: pick("cash") };
}

/** Every Category with spending, for the owner's form. */
export const spendingCategories = (facts: Facts) => [...new Set(facts.months.flatMap((m) => m.categories.map((c) => c.category)))].sort();

/** The last `n` full months: the current month is still running, so it's left out. */
export function fullMonths(facts: Facts, n: number): MonthSummary[] {
  return facts.months.filter((m) => m.month < facts.today.slice(0, 7)).slice(-n);
}

const round = (n: number, places = 2) => Math.round(n * 10 ** places) / 10 ** places;
const sum = (xs: number[]) => xs.reduce((t, x) => t + x, 0);

/** The measure's value now, or null when there isn't the data to compute it. */
export function measureValue(spec: GoalSpec, facts: Facts): number | null {
  const chosen = facts.accounts.filter((a) => spec.accountIds.includes(a.id));
  const balances = (list: FactAccount[]) => round(sum(list.map((a) => a.currentBalance ?? 0)));
  const months = fullMonths(facts, spec.months ?? 3);
  switch (spec.measure) {
    case "balance":
    case "debt":
      return chosen.length ? balances(chosen) : null;
    case "net_worth":
      return facts.accounts.length ? round(sum(facts.accounts.map((a) => (isLiabilityType(a.type) ? -1 : 1) * (a.currentBalance ?? 0)))) : null;
    case "portfolio_value":
      return round(facts.portfolioValue);
    case "emergency_fund": {
      const cash = balances(chosen.length ? chosen : facts.accounts.filter((a) => a.type === "depository"));
      const spending = sum(months.map((m) => m.spending)) / months.length;
      return months.length && spending > 0 ? round(cash / spending, 1) : null;
    }
    case "cash_flow":
      return months.length ? round(sum(months.map((m) => m.cashFlow)) / months.length) : null;
    case "savings_rate": {
      const income = sum(months.map((m) => m.income));
      return income > 0 ? round((sum(months.map((m) => m.cashFlow)) / income) * 100, 1) : null;
    }
    case "category_spending": {
      const name = spec.category?.toLowerCase();
      const spent = months.map((m) => m.categories.find((c) => c.category.toLowerCase() === name)?.amount ?? 0);
      return months.length ? round(sum(spent) / months.length) : null;
    }
  }
}

/** The value in the measure's unit: "$1,200.00", "4.2 months", "18.5%". */
export function formatMeasure(measure: Measure, v: number | null): string {
  if (v === null) return "—";
  const unit = def(measure).unit;
  if (unit === "months") return `${v.toLocaleString("en-US", { maximumFractionDigits: 1 })} month${v === 1 ? "" : "s"}`;
  if (unit === "percent") return `${v.toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
  return formatMoney(v);
}

/** One line saying what's measured, such as "Average monthly spending in Travel over the last 3 full months". */
export function describeSpec(spec: GoalSpec, facts: Facts): string {
  const names = facts.accounts.filter((a) => spec.accountIds.includes(a.id)).map((a) => a.name);
  const list = names.length ? names.join(", ") : "Accounts that are no longer connected";
  const over = `over the last ${spec.months === 1 ? "full month" : `${spec.months} full months`}`;
  switch (spec.measure) {
    case "balance":
      return `Current balance of ${list}`;
    case "debt":
      return `Amount owed on ${list}`;
    case "net_worth":
      return "Net worth across every Account";
    case "portfolio_value":
      return "Value of every Holding in the Portfolio";
    case "emergency_fund":
      return `Months of spending ${spec.accountIds.length ? list : "every bank Account"} would cover, at the average ${over}`;
    case "cash_flow":
      return `Average monthly Cash flow ${over}`;
    case "savings_rate":
      return `Savings rate ${over}`;
    case "category_spending":
      return `Average monthly spending in ${spec.category} ${over}`;
  }
}

export const reached = (measure: Measure, value: number, target: number) => (def(measure).direction === "up" ? value >= target : value <= target);

/** A Goal as Claude or the owner sends it, untrusted. */
export type GoalInput = {
  name: string;
  measure: string;
  accountIds?: string[];
  category?: string | null;
  months?: number | null;
  target: number;
  targetDate?: string | null;
  reason?: string;
};

export type CheckedGoal = GoalSpec & { name: string; target: number; targetDate: string | null; reason: string; value: number };

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Checks a Goal against the owner's data, returning it tidied, with the measure's current value. */
export function checkGoal(input: GoalInput, facts: Facts, { allowReached = false } = {}): CheckedGoal {
  const name = String(input.name ?? "").trim().replace(/\s+/g, " ");
  if (!name) throw new GoalError("Give the Goal a name.");
  if (name.length > 80) throw new GoalError("Keep the Goal's name under 80 characters.");
  if (!(input.measure in MEASURES)) throw new GoalError(`Choose what the Goal measures: one of ${MEASURE_KEYS.join(", ")}.`);
  const measure = input.measure as Measure;
  const d = def(measure);

  const accountIds = d.accounts ? [...new Set(input.accountIds ?? [])] : [];
  for (const id of accountIds) {
    const a = facts.accounts.find((x) => x.id === id);
    if (!a) throw new GoalError(`There's no Account with id "${id}". Use the ids get_balances gives.`);
    if (!fits(d.accounts!.kind, a.type)) {
      const want = { assets: "a bank or investment Account", liabilities: "a credit card or loan Account", cash: "a bank Account" }[d.accounts!.kind];
      throw new GoalError(`${a.name} isn't ${want}, so it can't count toward ${d.label}.`);
    }
  }
  if (d.accounts?.required && accountIds.length === 0) throw new GoalError(`Choose at least one Account for ${d.label}.`);

  let category: string | null = null;
  if (d.category) {
    const typed = String(input.category ?? "").trim().toLowerCase();
    category = spendingCategories(facts).find((c) => c.toLowerCase() === typed) ?? null;
    if (!typed) throw new GoalError("Choose a Category.");
    if (!category) throw new GoalError(`There's no spending in a Category called "${input.category}". Use a Category get_spending shows.`);
  }

  const months = d.months ? (input.months ?? d.months) : null;
  if (months !== null && !(Number.isInteger(months) && months >= 1 && months <= 12)) throw new GoalError("Average over 1 to 12 full months.");

  const target = Number(input.target);
  const [lo, hi] = d.unit === "percent" ? [-100, 100] : d.unit === "months" ? [0, 120] : [measure === "cash_flow" || measure === "net_worth" ? -1e9 : 0, 1e9];
  if (!Number.isFinite(target) || target < lo || target > hi) throw new GoalError(`Enter a target between ${formatMeasure(measure, lo)} and ${formatMeasure(measure, hi)}.`);

  const targetDate = input.targetDate ? String(input.targetDate) : null;
  if (targetDate !== null) {
    if (!DATE.test(targetDate) || Number.isNaN(Date.parse(targetDate))) throw new GoalError("Give the Target date as YYYY-MM-DD.");
    if (targetDate <= facts.today) throw new GoalError("Choose a Target date after today.");
    if (targetDate > `${Number(facts.today.slice(0, 4)) + 50}-12-31`) throw new GoalError("Choose a Target date within 50 years.");
  }

  const reason = String(input.reason ?? "").trim();
  if (reason.length > 2000) throw new GoalError("Keep the reasoning under 2,000 characters.");

  const spec = { measure, accountIds, category, months };
  const value = measureValue(spec, facts);
  if (value === null) {
    const why = d.months ? "there's no full month of spending and income yet" : "none of its Accounts have a balance yet";
    throw new GoalError(`Leafly can't measure ${d.label} yet: ${why}.`);
  }
  if (!allowReached && reached(measure, value, target)) {
    throw new GoalError(`That's already reached: ${describeSpec(spec, facts)} is ${formatMeasure(measure, value)}. Choose a target beyond it.`);
  }
  return { ...spec, name, target: round(target, 4), targetDate, reason, value };
}

const rowOf = (env: string, g: CheckedGoal) => ({
  plaidEnv: env,
  name: g.name,
  measure: g.measure,
  accountIds: g.accountIds,
  category: g.category,
  months: g.months,
  target: String(g.target),
  targetDate: g.targetDate,
  reason: g.reason,
});

async function start(db: Db, id: number, value: number, now: Date) {
  await db.insert(goalProgress).values({ goalId: id, date: localDate(now), value: String(value), takenAt: now });
}

/** Claude's Suggested goal (docs/adr/0011): stored for the owner to accept or reject, never started. */
export async function suggestGoal(db: Db, env: string, input: GoalInput, now = new Date()): Promise<{ id: number; currentValue: string }> {
  const g = checkGoal(input, await loadFacts(db, env, now));
  const [row] = await db.insert(goals).values({ ...rowOf(env, g), source: "claude", status: "suggested", createdAt: now }).returning({ id: goals.id });
  return { id: row.id, currentValue: formatMeasure(g.measure, g.value) };
}

/** A Goal the owner adds: it starts at once. */
export async function addGoal(db: Db, env: string, input: GoalInput, now = new Date()): Promise<number> {
  const g = checkGoal(input, await loadFacts(db, env, now));
  const [row] = await db
    .insert(goals)
    .values({ ...rowOf(env, g), source: "owner", status: "active", startValue: String(g.value), startedAt: now, createdAt: now, decidedAt: now })
    .returning({ id: goals.id });
  await start(db, row.id, g.value, now);
  return row.id;
}

async function find(db: Db, env: string, id: number, status: string) {
  const [g] = await db.select().from(goals).where(and(eq(goals.id, id), eq(goals.plaidEnv, env), eq(goals.status, status)));
  if (!g) throw new GoalError(status === "suggested" ? "That Suggested goal was already decided." : "That Goal isn't being tracked.");
  return g;
}

const inputOf = (g: typeof goals.$inferSelect): GoalInput => ({ ...g, target: Number(g.target) });

/** The owner accepts a Suggested goal: it's checked again against today's data and starts from today's value. */
export async function acceptGoal(db: Db, env: string, id: number, now = new Date()): Promise<void> {
  const g = checkGoal(inputOf(await find(db, env, id, "suggested")), await loadFacts(db, env, now));
  await db.update(goals).set({ status: "active", startValue: String(g.value), startedAt: now, decidedAt: now }).where(eq(goals.id, id));
  await start(db, id, g.value, now);
}

export async function rejectGoal(db: Db, env: string, id: number, now = new Date()): Promise<void> {
  await find(db, env, id, "suggested");
  await db.update(goals).set({ status: "rejected", decidedAt: now }).where(eq(goals.id, id));
}

/** The owner changes a tracked Goal's name, target or Target date. Its starting value stays. */
export async function updateGoal(db: Db, env: string, id: number, change: { name: string; target: number; targetDate: string | null }, now = new Date()): Promise<void> {
  const old = await find(db, env, id, "active");
  // A tracked Goal may be given a target it has already passed: it's then reached.
  const g = checkGoal({ ...inputOf(old), ...change }, await loadFacts(db, env, now), { allowReached: true });
  const achievedAt = reached(g.measure, g.value, g.target) ? (old.achievedAt ?? now) : null;
  await db.update(goals).set({ name: g.name, target: String(g.target), targetDate: g.targetDate, achievedAt }).where(eq(goals.id, id));
}

/** The owner stops tracking a Goal. Its row and history are kept. */
export async function stopGoal(db: Db, env: string, id: number, now = new Date()): Promise<void> {
  await find(db, env, id, "active");
  await db.update(goals).set({ status: "stopped", decidedAt: now }).where(eq(goals.id, id));
}

export type Progress = {
  value: number | null;
  reached: boolean;
  /** 0 to 1, from the starting value to the target. */
  fraction: number | null;
  /** Whether progress keeps up with a straight line from the start to the Target date; null without one. */
  onTrack: boolean | null;
  pastTargetDate: boolean;
  /** For a money balance with a Target date: the change still needed each month. */
  perMonth: number | null;
};

const DAY = 86_400_000;
const ON_TRACK_GRACE = 0.05;

/** How far a Goal has come. Pure, for testing. */
export function progressOf(
  g: { measure: Measure; target: number; startValue: number | null; startedAt: Date | null; targetDate: string | null; achievedAt: Date | null },
  value: number | null,
  now: Date,
): Progress {
  const isReached = g.achievedAt !== null || (value !== null && reached(g.measure, value, g.target));
  const today = localDate(now);
  const pastTargetDate = g.targetDate !== null && today > g.targetDate && !isReached;
  let fraction: number | null = null;
  if (isReached) fraction = 1;
  else if (value !== null && g.startValue !== null && g.target !== g.startValue) {
    fraction = Math.min(1, Math.max(0, (value - g.startValue) / (g.target - g.startValue)));
  }
  let onTrack: boolean | null = null;
  let perMonth: number | null = null;
  if (g.targetDate && g.startedAt && fraction !== null) {
    const end = new Date(`${g.targetDate}T23:59:59`).getTime();
    const total = end - g.startedAt.getTime();
    const expected = total > 0 ? Math.min(1, (now.getTime() - g.startedAt.getTime()) / total) : 1;
    // A few points of grace, so a Goal started today, or waiting for its next Sync, isn't "behind".
    onTrack = isReached || fraction + ON_TRACK_GRACE >= expected;
    const level = ["balance", "debt", "net_worth", "portfolio_value"].includes(g.measure);
    const monthsLeft = (end - now.getTime()) / (30.44 * DAY);
    if (level && !isReached && value !== null && monthsLeft > 0) perMonth = round(Math.abs(g.target - value) / Math.max(1, monthsLeft));
  }
  return { value, reached: isReached, fraction, onTrack, pastTargetDate, perMonth };
}

export type GoalView = {
  id: number;
  name: string;
  measure: Measure;
  measureLabel: string;
  description: string;
  unit: Unit;
  direction: "up" | "down";
  target: number;
  targetDate: string | null;
  reason: string;
  source: string;
  status: "suggested" | "active";
  startValue: number | null;
  startedAt: Date | null;
  achievedAt: Date | null;
  createdAt: Date;
  progress: Progress;
  /** Each day's latest recorded value, oldest first. */
  history: { date: string; value: number }[];
};

/** Suggested and tracked Goals with their progress now, newest first. Rejected and stopped ones are left out. */
export async function listGoals(db: Db, env: string, now = new Date(), facts?: Facts): Promise<GoalView[]> {
  const rows = await db
    .select()
    .from(goals)
    .where(and(eq(goals.plaidEnv, env), inArray(goals.status, ["suggested", "active"])))
    .orderBy(desc(goals.createdAt), desc(goals.id));
  if (rows.length === 0) return [];
  facts ??= await loadFacts(db, env, now);
  const points = await db
    .selectDistinctOn([goalProgress.goalId, goalProgress.date], { goalId: goalProgress.goalId, date: goalProgress.date, value: goalProgress.value })
    .from(goalProgress)
    .where(inArray(goalProgress.goalId, rows.map((r) => r.id)))
    .orderBy(asc(goalProgress.goalId), asc(goalProgress.date), desc(goalProgress.takenAt), desc(goalProgress.id));
  return rows.map((r) => {
    const measure = (r.measure in MEASURES ? r.measure : "net_worth") as Measure;
    const spec = { measure, accountIds: r.accountIds, category: r.category, months: r.months };
    const g = {
      measure,
      target: Number(r.target),
      startValue: r.startValue === null ? null : Number(r.startValue),
      startedAt: r.startedAt,
      targetDate: r.targetDate,
      achievedAt: r.achievedAt,
    };
    return {
      ...g,
      id: r.id,
      name: r.name,
      measureLabel: def(measure).label,
      description: describeSpec(spec, facts),
      unit: def(measure).unit,
      direction: def(measure).direction,
      reason: r.reason,
      source: r.source,
      status: r.status as "suggested" | "active",
      createdAt: r.createdAt,
      progress: progressOf(g, measureValue(spec, facts), now),
      history: points.filter((p) => p.goalId === r.id).map((p) => ({ date: p.date, value: Number(p.value) })),
    };
  });
}

/** A Suggested goal as the AI panel and the Goals page show it, ready to send to the browser. */
export type SuggestionCard = { id: number; name: string; description: string; target: string; now: string; targetDate: string | null; reason: string };

export const suggestionCard = (g: GoalView): SuggestionCard => ({
  id: g.id,
  name: g.name,
  description: g.description,
  target: formatMeasure(g.measure, g.target),
  now: formatMeasure(g.measure, g.progress.value),
  targetDate: g.targetDate,
  reason: g.reason,
});

/** After each Sync: records every tracked Goal's value and marks the ones reached. */
export async function checkGoals(db: Db, env: string, now = new Date()): Promise<{ reached: string[] }> {
  const rows = await db.select().from(goals).where(and(eq(goals.plaidEnv, env), eq(goals.status, "active")));
  if (rows.length === 0) return { reached: [] };
  const facts = await loadFacts(db, env, now);
  const newly: string[] = [];
  for (const r of rows) {
    if (!(r.measure in MEASURES)) continue;
    const measure = r.measure as Measure;
    const value = measureValue({ measure, accountIds: r.accountIds, category: r.category, months: r.months }, facts);
    if (value === null) continue;
    await db.insert(goalProgress).values({ goalId: r.id, date: facts.today, value: String(value), takenAt: now });
    if (!r.achievedAt && reached(measure, value, Number(r.target))) {
      await db.update(goals).set({ achievedAt: now }).where(eq(goals.id, r.id));
      newly.push(r.name);
    }
  }
  return { reached: newly };
}
