"use client";

import { useSyncExternalStore } from "react";

/** A glossary term showing on the current page. */
export type PageTerm = { term: string; definition: string; lessonHref?: string };

// Every <Term> on screen registers here (several may share a term), in the order they mount.
let terms: PageTerm[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Adds a term while it's on screen; returns the function that removes it. */
export function registerPageTerm(t: PageTerm): () => void {
  terms = [...terms, t];
  emit();
  return () => {
    const i = terms.indexOf(t);
    if (i >= 0) terms = [...terms.slice(0, i), ...terms.slice(i + 1)];
    emit();
  };
}

const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
const none: PageTerm[] = [];

/** The glossary terms on the current page, in the order they appeared. */
export const usePageTerms = () => useSyncExternalStore(subscribe, () => terms, () => none);
