"use client";

import { useActionState } from "react";
import { setBudgetAction, type BudgetFormState } from "@/app/(app)/spending/actions";

const field = "rounded border border-zinc-300 bg-transparent px-2 py-1 dark:border-zinc-700";

/** Sets a monthly Budget for a Category; picking one that has a Budget changes it. */
export function BudgetForm({ categories }: { categories: string[] }) {
  const [state, action, pending] = useActionState<BudgetFormState, FormData>(setBudgetAction, { status: "idle" });
  return (
    <form action={action} className="flex flex-wrap items-end gap-3 text-sm">
      <label className="flex flex-col gap-1">
        Category
        <input name="category" list="budget-categories" required className={field} />
        <datalist id="budget-categories">
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </label>
      <label className="flex flex-col gap-1">
        Monthly Budget ($)
        <input name="monthly" type="number" min="1" step="1" required className={`${field} w-32`} />
      </label>
      <button type="submit" disabled={pending} className="rounded bg-emerald-700 px-3 py-1 text-white hover:bg-emerald-800 disabled:opacity-50">
        Set Budget
      </button>
      <p aria-live="polite" className={`basis-full text-sm ${state.status === "error" ? "text-red-700 dark:text-red-400" : "text-zinc-600 dark:text-zinc-400"}`}>
        {state.message}
      </p>
    </form>
  );
}
