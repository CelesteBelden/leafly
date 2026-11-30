"use client";

import { useActionState, useState } from "react";
import { addGoalAction, type GoalFormState } from "@/app/(app)/goals/actions";

const field = "rounded border border-zinc-300 bg-transparent px-2 py-1 dark:border-zinc-700";

export type MeasureOption = {
  key: string;
  label: string;
  unit: "money" | "months" | "percent";
  /** Which Accounts it can use, and whether at least one is needed. */
  accounts?: { kind: "assets" | "liabilities" | "cash"; required: boolean };
  category?: boolean;
  months?: number;
};

type AccountOption = { id: string; name: string };

const UNIT_LABEL = { money: "($)", months: "(months of spending)", percent: "(%)" };

export type GoalFormProps = { measures: MeasureOption[]; accounts: Record<"assets" | "liabilities" | "cash", AccountOption[]>; categories: string[] };

/**
 * Adds a Goal by hand. The fields follow the chosen measure: Accounts, a Category, or months to
 * average over. `onAdded` runs once the Goal is saved.
 */
export function GoalForm({ measures, accounts, categories, onAdded }: GoalFormProps & { onAdded?: () => void }) {
  const [state, action, pending] = useActionState<GoalFormState, FormData>(async (prev, f) => {
    const next = await addGoalAction(prev, f);
    if (next.status === "ok") onAdded?.();
    return next;
  }, { status: "idle" });
  const [key, setKey] = useState(measures[0].key);
  const m = measures.find((x) => x.key === key)!;
  return (
    <form action={action} className="flex flex-col gap-3 text-sm">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1">
          Name
          <input name="name" required maxLength={80} className={`${field} w-64`} />
        </label>
        <label className="flex flex-col gap-1">
          Measures
          <select name="measure" value={key} onChange={(e) => setKey(e.target.value)} className={field}>
            {measures.map((x) => (
              <option key={x.key} value={x.key}>
                {x.label}
              </option>
            ))}
          </select>
        </label>
        {m.category && (
          <label className="flex flex-col gap-1">
            Category
            <input name="category" list="goal-categories" required className={field} />
            <datalist id="goal-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
        )}
        {m.months && (
          <label className="flex flex-col gap-1">
            Average over (full months)
            <input name="months" type="number" min="1" max="12" step="1" defaultValue={m.months} className={`${field} w-24`} />
          </label>
        )}
        <label className="flex flex-col gap-1">
          Target {UNIT_LABEL[m.unit]}
          <input name="target" type="number" step="any" required className={`${field} w-32`} />
        </label>
        <label className="flex flex-col gap-1">
          Target date (optional)
          <input name="targetDate" type="date" className={field} />
        </label>
      </div>
      {m.accounts && (
        <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
          <legend className="mb-1">{m.accounts.required ? "Accounts" : "Accounts (every bank Account if none are ticked)"}</legend>
          {accounts[m.accounts.kind].length === 0 && <span className="text-zinc-500">No Accounts of this kind yet.</span>}
          {accounts[m.accounts.kind].map((a) => (
            <label key={a.id} className="flex items-center gap-1">
              <input type="checkbox" name="accountIds" value={a.id} />
              {a.name}
            </label>
          ))}
        </fieldset>
      )}
      <label className="flex flex-col gap-1">
        Why (optional)
        <textarea name="reason" rows={2} maxLength={2000} className={`${field} max-w-2xl`} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className="rounded bg-emerald-700 px-3 py-1 text-white hover:bg-emerald-800 disabled:opacity-50">
          Add Goal
        </button>
        <p aria-live="polite" className={state.status === "error" ? "text-red-700 dark:text-red-400" : "text-zinc-600 dark:text-zinc-400"}>
          {state.message}
        </p>
      </div>
    </form>
  );
}
