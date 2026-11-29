"use client";

import { useActionState } from "react";
import { setThresholdAction, type ThresholdState } from "@/app/(app)/unusual-actions";

/** The Unusual charge threshold, in whole dollars; empty means off. */
export function ThresholdForm({ current }: { current: number | null }) {
  const [state, action, pending] = useActionState<ThresholdState, FormData>(setThresholdAction, { status: "idle" });
  return (
    <form action={action} className="flex flex-col gap-2 text-sm">
      <label className="flex flex-col gap-1">
        Flag any charge over
        <span className="flex items-center gap-1">
          $
          <input
            name="threshold"
            inputMode="decimal"
            defaultValue={current ?? ""}
            placeholder="Off"
            className="w-32 rounded border border-zinc-300 bg-transparent px-2 py-1 dark:border-zinc-700"
          />
        </span>
      </label>
      <button
        type="submit"
        disabled={pending}
        className="w-fit rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
      >
        {pending ? "Saving…" : "Save threshold"}
      </button>
      <p role={state.status === "error" ? "alert" : "status"} className={state.status === "error" ? "text-red-700 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}>
        {state.message}
      </p>
    </form>
  );
}
