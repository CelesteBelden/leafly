"use client";

import { useState } from "react";
import type { Lesson } from "@/server/lessons";

/** A Lesson's three questions. Picking a choice shows whether it's right, and why. */
export function KnowledgeCheck({ questions }: { questions: Lesson["knowledgeCheck"] }) {
  const [picked, setPicked] = useState<(number | null)[]>(() => questions.map(() => null));
  return (
    <ol className="flex flex-col gap-6">
      {questions.map((q, i) => {
        const p = picked[i];
        return (
          <li key={i} className="flex flex-col gap-2">
            <p className="font-medium">
              {i + 1}. {q.question}
            </p>
            <div role="group" aria-label={`Question ${i + 1}`} className="flex flex-col gap-1.5">
              {q.choices.map((c, j) => {
                const state = p === null ? "" : j === q.answer ? "border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50" : j === p ? "border-red-600 bg-red-50 dark:bg-red-950/40" : "opacity-60";
                return (
                  <button
                    key={j}
                    type="button"
                    disabled={p !== null}
                    aria-pressed={p === j}
                    onClick={() => setPicked((ps) => ps.map((x, k) => (k === i ? j : x)))}
                    className={`rounded-md border border-zinc-300 px-3 py-2 text-left text-sm enabled:hover:bg-zinc-100 dark:border-zinc-700 dark:enabled:hover:bg-zinc-900 ${state}`}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
            {p !== null && (
              <p aria-live="polite" className="text-sm">
                <span className="font-semibold">{p === q.answer ? "Right. " : "Not quite. "}</span>
                {q.explanation}
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}
