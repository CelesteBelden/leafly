import { and, asc, eq } from "drizzle-orm";
import { CategoryError, categoryNames, loadRules, tidy } from "./categories";
import type { Db } from "./db";
import { budgets } from "./db/schema";
import type { MonthSummary } from "./spending";

/** Budgets (GLOSSARY.md): a monthly spending limit per Category, checked against the Spending view's figures. */

export type Budget = { category: string; monthly: number };

export async function listBudgets(db: Db, env: string): Promise<Budget[]> {
  const rows = await db.select().from(budgets).where(eq(budgets.plaidEnv, env)).orderBy(asc(budgets.category));
  return rows.map((r) => ({ category: r.category, monthly: Number(r.monthly) }));
}

/**
 * Sets (or changes) a Category's monthly Budget. A name that differs only in case from an
 * existing Category uses the existing spelling, so the Budget matches its Transactions.
 */
export async function setBudget(db: Db, env: string, category: string, monthly: number): Promise<Budget> {
  const typed = tidy(category);
  if (!typed) throw new CategoryError("Choose a Category.");
  if (typed.length > 60) throw new CategoryError("Keep the Category under 60 characters.");
  if (!Number.isFinite(monthly) || monthly <= 0 || monthly > 10_000_000) throw new CategoryError("Enter a monthly Budget above $0.");
  const name = (await categoryNames(db, await loadRules().catch(() => []))).find((n) => n.toLowerCase() === typed.toLowerCase()) ?? typed;
  const amount = (Math.round(monthly * 100) / 100).toFixed(2);
  await db
    .insert(budgets)
    .values({ plaidEnv: env, category: name, monthly: amount })
    .onConflictDoUpdate({ target: [budgets.plaidEnv, budgets.category], set: { monthly: amount, updatedAt: new Date() } });
  return { category: name, monthly: Number(amount) };
}

export async function removeBudget(db: Db, env: string, category: string): Promise<void> {
  await db.delete(budgets).where(and(eq(budgets.plaidEnv, env), eq(budgets.category, category)));
}

export type BudgetProgress = Budget & { spent: number; left: number; over: boolean };

/** Each Budget against one month's spending in its Category, most used first. Pure, for testing. */
export function budgetProgress(month: MonthSummary | undefined, list: Budget[]): BudgetProgress[] {
  return list
    .map((b) => {
      const spent = month?.categories.find((c) => c.category === b.category)?.amount ?? 0;
      return { ...b, spent, left: Math.round((b.monthly - spent) * 100) / 100, over: spent > b.monthly };
    })
    .sort((a, b) => b.spent / b.monthly - a.spent / a.monthly);
}
