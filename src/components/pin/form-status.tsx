"use client";

import type { PinFormState } from "@/server/pin/guard";

/** Announces a PIN form's result to screen readers and shows it on screen. */
export function FormStatus({ state }: { state: PinFormState }) {
  if (state.status === "idle") return <p role="status" className="sr-only" />;
  const lockedUntil = state.status === "error" && state.lockedUntil
    ? ` until ${new Date(state.lockedUntil).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`
    : "";
  return (
    <p
      role={state.status === "error" ? "alert" : "status"}
      className={state.status === "error" ? "text-sm text-red-700 dark:text-red-400" : "text-sm text-emerald-700 dark:text-emerald-400"}
    >
      {state.message}
      {lockedUntil}
    </p>
  );
}

export const buttonClass =
  "w-fit rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60";
