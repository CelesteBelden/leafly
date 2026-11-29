"use client";

import { useEffect, useState } from "react";
import { markConceptCardSeenAction } from "@/app/(app)/concept-card-actions";
import { usePageTerms } from "./page-terms";

/**
 * A Concept card: the first time a glossary term is on screen, a short card explains it and
 * links to its Lesson. One card at a time; each is recorded as seen when it shows, so it
 * never shows again.
 */
export function ConceptCard({ seen }: { seen: string[] }) {
  const onPage = usePageTerms();
  const [done, setDone] = useState(() => new Set(seen));
  const card = onPage.find((t) => !done.has(t.term));
  const term = card?.term;

  useEffect(() => {
    if (term) markConceptCardSeenAction(term);
  }, [term]);

  if (!card) return null;
  return (
    <aside
      aria-label="New term"
      className="fixed bottom-4 left-4 z-30 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2 rounded-lg border border-emerald-300 bg-white p-4 text-sm shadow-lg dark:border-emerald-800 dark:bg-zinc-900"
    >
      <p className="text-xs font-medium tracking-wide text-emerald-700 uppercase dark:text-emerald-400">New term</p>
      <p className="text-base font-semibold">{card.term}</p>
      <p className="text-zinc-700 dark:text-zinc-300">{card.definition}</p>
      <div className="flex items-center justify-between gap-2 pt-1">
        {card.lessonHref ? (
          <a href={card.lessonHref} className="text-emerald-700 underline dark:text-emerald-400">
            Read the Lesson
          </a>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={() => setDone((d) => new Set(d).add(card.term))}
          className="rounded-md border border-zinc-300 px-3 py-1 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
        >
          Got it
        </button>
      </div>
    </aside>
  );
}
