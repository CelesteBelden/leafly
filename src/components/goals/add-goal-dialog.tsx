"use client";

import { useEffect, useId, useRef } from "react";
import { GoalForm, type GoalFormProps } from "./goal-form";

/** The Add Goal button, and the dialog holding the form. */
export function AddGoalDialog(props: GoalFormProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const close = () => ref.current?.close();
  // Next keeps a page it navigates away from mounted but hidden: an open modal there would
  // leave the next page inert.
  useEffect(() => () => ref.current?.close(), []);
  return (
    <>
      <button type="button" onClick={() => ref.current?.showModal()} className="rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-800">
        Add Goal
      </button>
      <dialog
        ref={ref}
        aria-labelledby={titleId}
        onClick={(e) => e.target === e.currentTarget && close()}
        className="m-auto w-[calc(100%-2rem)] max-w-2xl rounded-xl border border-zinc-200 bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/50 dark:border-zinc-800"
      >
        <div className="flex flex-col gap-4 p-6">
          <header className="flex items-start justify-between gap-4">
            <h2 id={titleId} className="text-xl font-semibold">
              Add a Goal
            </h2>
            <button type="button" onClick={close} aria-label="Close" className="rounded px-2 text-xl leading-none text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100">
              ×
            </button>
          </header>
          <GoalForm {...props} onAdded={close} />
        </div>
      </dialog>
    </>
  );
}
