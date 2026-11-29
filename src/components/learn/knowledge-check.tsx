"use client";

import Link from "next/link";
import { useState } from "react";
import { recordKnowledgeCheckAction } from "@/app/(app)/learn/actions";
import type { Lesson } from "@/server/lessons";

type Result = Awaited<ReturnType<typeof recordKnowledgeCheckAction>>;

/**
 * A Lesson's three questions. Picking a choice shows whether it's right, and why. Once all
 * are answered, the first picks are scored on the server and count toward the topic's Level.
 */
export function KnowledgeCheck({ lessonId, topic, questions }: { lessonId: number; topic: string; questions: Lesson["knowledgeCheck"] }) {
  const [picked, setPicked] = useState<(number | null)[]>(() => questions.map(() => null));
  const [result, setResult] = useState<Result>(null);
  const pick = (i: number, j: number) => {
    const next = picked.map((x, k) => (k === i ? j : x));
    setPicked(next);
    if (next.every((x) => x !== null)) recordKnowledgeCheckAction(lessonId, next as number[]).then(setResult);
  };
  return (
    <div className="flex flex-col gap-6">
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
                      onClick={() => pick(i, j)}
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
      {result && (
        <p aria-live="polite" className="rounded-md border border-zinc-200 p-3 text-sm dark:border-zinc-800">
          <span className="font-semibold">
            {result.correct} of {result.total} right.{" "}
          </span>
          {result.passed
            ? `Knowledge check passed: it counts toward your ${topic} Level.`
            : "Two right passes it. Write the Lesson again for new questions."}{" "}
          <Link href="/learn" className="text-emerald-700 underline dark:text-emerald-400">
            See your Levels
          </Link>
        </p>
      )}
    </div>
  );
}
