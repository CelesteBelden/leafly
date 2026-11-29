"use client";

import { useActionState } from "react";
import { syncNowAction, type SyncNowState } from "@/app/(app)/connections/actions";
import { buttonClass } from "@/components/pin/form-status";

/** Runs a Sync of every Connection and reports what changed. */
export function SyncButton() {
  const [state, action, pending] = useActionState<SyncNowState>(syncNowAction, { status: "idle" });
  return (
    <form action={action} className="flex flex-col gap-2">
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Syncing…" : "Sync now"}
      </button>
      <p
        role={state.status === "done" && !state.ok ? "alert" : "status"}
        className={
          state.status === "done" && !state.ok
            ? "max-w-2xl text-sm text-red-700 dark:text-red-400"
            : "max-w-2xl text-sm text-zinc-600 dark:text-zinc-400"
        }
      >
        {state.status === "done" ? state.message : ""}
      </p>
    </form>
  );
}
