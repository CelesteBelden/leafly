"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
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
 *
 * The definition is `position: fixed`, placed from the term's on-screen box, so a scrolling
 * table wrapper can't clip it or grow scrollbars around it. It flips above the term when
 * there's no room below and stays inside the viewport.
 */
export function TermTooltip({ term, definition, lessonHref, children }: Props) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const triggerRef = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLSpanElement>(null);
  // So its Concept card can show the first time the owner meets it.
  useEffect(() => registerPageTerm({ term, definition, lessonHref }), [term, definition, lessonHref]);
  useLayoutEffect(() => {
    const trigger = triggerRef.current;
    const tip = tipRef.current;
    if (!open || !trigger || !tip) return;
    const place = () => {
      const r = trigger.getBoundingClientRect();
      const gap = 4;
      const edge = 8;
      const below = r.bottom + gap;
      const above = r.top - gap - tip.offsetHeight;
      const fitsBelow = below + tip.offsetHeight <= window.innerHeight - edge;
      tip.style.top = `${fitsBelow || above < edge ? below : above}px`;
      tip.style.left = `${Math.max(edge, Math.min(r.left, window.innerWidth - tip.offsetWidth - edge))}px`;
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open]);
  return (
    <span
      className="inline"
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
        ref={triggerRef}
        tabIndex={0}
        aria-describedby={id}
        className="cursor-help underline decoration-zinc-400 decoration-dotted underline-offset-4 outline-offset-2 dark:decoration-zinc-500"
      >
        {children}
      </span>
      <span
        ref={tipRef}
        id={id}
        role="tooltip"
        className={`fixed z-40 w-72 max-w-[80vw] rounded-md border border-zinc-200 bg-white p-3 text-left text-sm font-normal text-zinc-700 shadow-lg dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 ${open ? "block" : "hidden"}`}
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
