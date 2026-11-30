"use client";

import { useState, useTransition } from "react";
import { acceptSuggestionAction, rejectSuggestionAction } from "@/app/(app)/investments/policy/actions";
import { PinForm } from "@/components/pin/pin-form";
import type { PendingPolicySuggestion } from "@/server/policy";
import { ComparisonView } from "./comparison";

/** Claude's Suggested Policy revision, for the owner to save with the PIN or reject (docs/adr/0013). */
export function PolicySuggestion({ s }: { s: PendingPolicySuggestion }) {
  const [rejecting, start] = useTransition();
  const [error, setError] = useState<string>();
  return (
    <section aria-label="Suggested Policy revision" className="flex max-w-3xl flex-col gap-4 rounded-lg border border-emerald-300 p-4 dark:border-emerald-800">
      <header className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold">{s.kind === "initial" ? "Your first IPS, worked out with Claude" : "Suggested Policy revision"}</h2>
        <p className="text-xs text-zinc-500">Drafted {s.createdAt.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</p>
      </header>
      <p className="text-sm whitespace-pre-wrap">{s.note}</p>
      {s.stale && (
        <p role="alert" className="text-sm text-amber-800 dark:text-amber-300">
          Your IPS has changed since Claude drafted this, so it can&apos;t be saved. Reject it and ask Claude for a fresh one.
        </p>
      )}
      <ComparisonView comparison={s.comparison} />
      <div className="flex flex-col gap-3">
        {!s.stale && (
          <div className="max-w-md">
            <PinForm action={acceptSuggestionAction} submitLabel={s.kind === "initial" ? "Save as my IPS" : "Save this Policy revision"}>
              <input type="hidden" name="suggestionId" value={s.id} />
            </PinForm>
          </div>
        )}
        <button
          type="button"
          disabled={rejecting}
          onClick={() => start(async () => setError((await rejectSuggestionAction(s.id)).error))}
          className="self-start rounded-md border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
        >
          {rejecting ? "Rejecting…" : "Reject"}
        </button>
        {error && <p className="text-sm text-red-700 dark:text-red-400">{error}</p>}
      </div>
    </section>
  );
}
