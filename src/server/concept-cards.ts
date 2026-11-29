import type { Db } from "./db";
import { conceptCardsSeen } from "./db/schema";

/** The glossary terms whose Concept card has been shown. */
export async function seenConceptCards(db: Db): Promise<string[]> {
  return (await db.select({ term: conceptCardsSeen.term }).from(conceptCardsSeen)).map((r) => r.term);
}

/** Records that a term's Concept card was shown, so it never shows again. */
export async function markConceptCardSeen(db: Db, term: string): Promise<void> {
  await db.insert(conceptCardsSeen).values({ term }).onConflictDoNothing();
}
