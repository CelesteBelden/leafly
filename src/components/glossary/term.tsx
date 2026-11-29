import type { ReactNode } from "react";
import { lookupTerm, termSlug } from "@/server/glossary";
import { TermTooltip } from "./term-tooltip";

/**
 * A glossary term in UI copy: shows its definition from GLOSSARY.md on hover and focus.
 * `name` must be a GLOSSARY.md term (case-insensitive); children override the visible text,
 * for plurals: <Term name="Holding">Holdings</Term>. Unknown names throw.
 */
export function Term({ name, children }: { name: string; children?: ReactNode }) {
  const entry = lookupTerm(name);
  return (
    <TermTooltip term={entry.term} definition={entry.definition} lessonHref={`/learn/${termSlug(entry.term)}`}>
      {children ?? entry.term}
    </TermTooltip>
  );
}
