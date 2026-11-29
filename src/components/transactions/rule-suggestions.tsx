"use client";

import { useState, useTransition, type ReactNode } from "react";
import { decideSuggestionAction, suggestRulesAction, type CategoryFormState } from "@/app/(app)/transactions/actions";
import type { PendingSuggestion } from "@/server/rule-suggestions";

const button = "rounded-md border border-zinc-300 px-3 py-1 text-sm hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800";

/**
 * Categorization rules Claude suggested, each for the owner to accept (saved like any other
 * rule) or reject, and the button that asks for more. `rulesTerm` is the server-rendered term.
 */
export function RuleSuggestions({ pending, rulesTerm }: { pending: PendingSuggestion[]; rulesTerm: ReactNode }) {
  const [busy, start] = useTransition();
  const [asking, setAsking] = useState(false);
  const [state, setState] = useState<CategoryFormState>({ status: "idle" });
  const run = (f: () => Promise<CategoryFormState>, ask = false) =>
    start(async () => {
      setAsking(ask);
      setState(await f());
      setAsking(false);
    });

  return (
    <section aria-label="Suggested Categorization rules" className="flex flex-col gap-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Suggested {rulesTerm}</h2>
        <button type="button" disabled={busy} onClick={() => run(suggestRulesAction, true)} className={button}>
          {asking ? "Claude is looking…" : "Ask Claude to suggest rules"}
        </button>
      </div>
      <p aria-live="polite" className={`text-sm ${state.status === "error" ? "text-red-700 dark:text-red-400" : "text-zinc-600 dark:text-zinc-400"}`}>
        {asking ? "Claude is reading your Transactions by merchant. It takes about a minute." : state.message}
      </p>
      {pending.length > 0 && (
        <ul className="flex flex-col divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
          {pending.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span>
                  Containing <span className="font-mono font-medium">&ldquo;{s.contains}&rdquo;</span> → <span className="font-medium">{s.category}</span>
                </span>
                <span className="text-zinc-600 dark:text-zinc-400">{s.reason}</span>
                <span className="text-xs text-zinc-500">
                  Matches {s.matching} Transaction{s.matching === 1 ? "" : "s"}; changes {s.changing}.
                </span>
              </div>
              <div className="flex gap-2">
                <button type="button" disabled={busy} onClick={() => run(() => decideSuggestionAction(s.id, true))} className={button} aria-label={`Accept: "${s.contains}" → ${s.category}`}>
                  Accept
                </button>
                <button type="button" disabled={busy} onClick={() => run(() => decideSuggestionAction(s.id, false))} className={button} aria-label={`Reject: "${s.contains}" → ${s.category}`}>
                  Reject
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
