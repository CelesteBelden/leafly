"use client";

import { useActionState, useState, useTransition } from "react";
import { stopGoalAction, updateGoalAction, type GoalFormState } from "@/app/(app)/goals/actions";

const field = "rounded border border-zinc-300 bg-transparent px-2 py-1 dark:border-zinc-700";
const button = "rounded-md border border-zinc-300 px-3 py-1 text-sm hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800";

/** Changes a tracked Goal's name, target or Target date, or stops tracking it. */
export function GoalEditor({ id, name, target, targetDate, unitLabel }: { id: number; name: string; target: number; targetDate: string | null; unitLabel: string }) {
  const [state, action, pending] = useActionState<GoalFormState, FormData>(updateGoalAction, { status: "idle" });
  const [stopping, start] = useTransition();
  const [stopState, setStopState] = useState<GoalFormState>({ status: "idle" });
  const shown = stopState.status !== "idle" ? stopState : state;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100">Change or stop</summary>
      <form action={action} className="mt-2 flex flex-wrap items-end gap-3">
        <input type="hidden" name="id" value={id} />
        <label className="flex flex-col gap-1">
          Name
          <input name="name" defaultValue={name} required maxLength={80} className={`${field} w-56`} />
        </label>
        <label className="flex flex-col gap-1">
          Target {unitLabel}
          <input name="target" type="number" step="any" defaultValue={target} required className={`${field} w-32`} />
        </label>
        <label className="flex flex-col gap-1">
          Target date
          <input name="targetDate" type="date" defaultValue={targetDate ?? ""} className={field} />
        </label>
        <button type="submit" disabled={pending} className={button}>
          Save
        </button>
        <button type="button" disabled={stopping} onClick={() => start(async () => setStopState(await stopGoalAction(id)))} className={button}>
          Stop tracking
        </button>
      </form>
      <p aria-live="polite" className={`mt-1 ${shown.status === "error" ? "text-red-700 dark:text-red-400" : "text-zinc-600 dark:text-zinc-400"}`}>
        {shown.message}
      </p>
    </details>
  );
}
