"use server";

import { markConceptCardSeen } from "@/server/concept-cards";
import { getDb } from "@/server/db";
import { lookupSlug, termSlug } from "@/server/glossary";

/** Records that a glossary term's Concept card was shown. Ignores anything not in the glossary. */
export async function markConceptCardSeenAction(term: string): Promise<void> {
  const entry = lookupSlug(termSlug(String(term)));
  if (entry) await markConceptCardSeen(await getDb(), entry.term);
}
