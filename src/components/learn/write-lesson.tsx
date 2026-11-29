"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { writeLessonAction } from "@/app/(app)/learn/actions";

/** Starts Claude writing a Lesson: on its own when `auto` (no Lesson yet), else from a button. */
export function WriteLesson({ slug, auto = false, label }: { slug: string; auto?: boolean; label: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const started = useRef(false);
  const write = () =>
    start(async () => {
      setError(undefined);
      setError((await writeLessonAction(slug)).error);
    });
  useEffect(() => {
    // Once, even when React runs effects twice in development.
    if (auto && !started.current) {
      started.current = true;
      write();
    }
  });
  return (
    <div className="flex flex-col items-start gap-2 text-sm">
      <p aria-live="polite" className="text-zinc-600 dark:text-zinc-400">
        {pending && "Claude is writing this Lesson with your numbers. It takes about a minute."}
      </p>
      {error && <p className="text-red-700 dark:text-red-400">{error}</p>}
      {!pending && (!auto || error) && (
        <button type="button" onClick={write} className="rounded-md border border-zinc-300 px-3 py-1.5 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900">
          {error ? "Try again" : label}
        </button>
      )}
    </div>
  );
}
