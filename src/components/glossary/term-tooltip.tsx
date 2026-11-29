"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { registerPageTerm } from "./page-terms";

type Props = {
  term: string;
  definition: string;
  /** The term's Lesson page. */
  lessonHref?: string;
  children: ReactNode;
};

/**
 * A glossary term with its definition on hover and keyboard focus. Escape dismisses it, and
 * the pointer can move onto the definition without it closing (WCAG 1.4.13).
 */
export function TermTooltip({ term, definition, lessonHref, children }: Props) {
  const [open, setOpen] = useState(false);
  const id = useId();
  // So its Concept card can show the first time the owner meets it.
  useEffect(() => registerPageTerm({ term, definition, lessonHref }), [term, definition, lessonHref]);
  return (
    <span
      className="relative inline"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
    >
      <span
        tabIndex={0}
        aria-describedby={id}
        className="cursor-help underline decoration-zinc-400 decoration-dotted underline-offset-4 outline-offset-2 dark:decoration-zinc-500"
      >
        {children}
      </span>
      <span
        id={id}
        role="tooltip"
        className={`absolute top-full left-0 z-20 mt-1 w-72 max-w-[80vw] rounded-md border border-zinc-200 bg-white p-3 text-left text-sm font-normal text-zinc-700 shadow-lg dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 ${open ? "block" : "hidden"}`}
      >
        <span className="mb-1 block font-semibold text-zinc-900 dark:text-zinc-50">{term}</span>
        {definition}
        {lessonHref && (
          <a href={lessonHref} className="mt-2 block text-emerald-700 underline dark:text-emerald-400">
            Read the Lesson
          </a>
        )}
      </span>
    </span>
  );
}
