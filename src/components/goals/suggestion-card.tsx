"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { decideGoalAction, type GoalFormState } from "@/app/(app)/goals/actions";
import type { SuggestionCard } from "@/server/goals";

const button = "rounded-md border border-zinc-300 px-3 py-1 text-sm hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800";

const longDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

/** One Suggested goal for the owner to accept or reject (docs/adr/0011), in the AI panel or on the Goals page. */
export function GoalSuggestion({ card, inPanel = false }: { card: SuggestionCard; inPanel?: boolean }) {
  const [busy, start] = useTransition();
  const [state, setState] = useState<GoalFormState>({ status: "idle" });
  const decided = state.status === "ok";
  return (
    <article aria-label={`Suggested goal: ${card.name}`} className="flex flex-col gap-2 rounded-lg border border-emerald-300 bg-emerald-50/50 p-3 text-sm dark:border-emerald-800 dark:bg-emerald-950/30">
      <p className="text-xs font-medium tracking-wide text-emerald-800 uppercase dark:text-emerald-300">Suggested goal</p>
      <h3 className="font-semibold">{card.name}</h3>
      <p className="text-zinc-600 dark:text-zinc-400">{card.description}</p>
      <p>
        <span className="font-medium">{card.now}</span> now → <span className="font-medium">{card.target}</span>
        {card.targetDate && <> by {longDate(card.targetDate)}</>}
      </p>
      {card.reason && <p className="whitespace-pre-wrap text-zinc-700 dark:text-zinc-300">{card.reason}</p>}
      {!decided && (
        <div className="flex gap-2">
          <button type="button" disabled={busy} onClick={() => start(async () => setState(await decideGoalAction(card.id, true)))} className={button} aria-label={`Accept: ${card.name}`}>
            Accept
          </button>
          <button type="button" disabled={busy} onClick={() => start(async () => setState(await decideGoalAction(card.id, false)))} className={button} aria-label={`Reject: ${card.name}`}>
            Reject
          </button>
        </div>
      )}
      <p aria-live="polite" className={state.status === "error" ? "text-red-700 dark:text-red-400" : "text-zinc-600 dark:text-zinc-400"}>
        {state.message}
        {decided && inPanel && state.message?.startsWith("Accepted") && (
          <>
            {" "}
            <Link href="/goals" className="text-emerald-700 underline dark:text-emerald-400">
              See Goals
            </Link>
          </>
        )}
      </p>
    </article>
  );
}
