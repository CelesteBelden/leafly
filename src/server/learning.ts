import { eq, gte, sql } from "drizzle-orm";
import type { Db } from "./db";
import { knowledgeChecks, lessons } from "./db/schema";
import type { GlossaryEntry } from "./glossary";
import { parseLesson } from "./lessons";

/** Two right out of three passes a Knowledge check. */
const passes = (correct: number, total: number) => correct * 3 >= total * 2;

/**
 * Scores the owner's first picks against the stored Lesson, so the browser can't claim a
 * score, and records the result. Returns null if the Lesson or picks don't fit.
 */
export async function recordKnowledgeCheck(db: Db, lessonId: number, picks: number[]) {
  const [row] = await db.select().from(lessons).where(eq(lessons.id, lessonId));
  const lesson = row && parseLesson(row.content);
  const questions = lesson?.knowledgeCheck;
  if (!questions || picks.length !== questions.length) return null;
  const correct = questions.filter((q, i) => picks[i] === q.answer).length;
  await db.insert(knowledgeChecks).values({ lessonId, term: row.term, correct, total: questions.length });
  return { correct, total: questions.length, passed: passes(correct, questions.length) };
}

/** Terms whose Knowledge check the owner has passed at least once. */
export async function passedTerms(db: Db): Promise<Set<string>> {
  const rows = await db
    .selectDistinct({ term: knowledgeChecks.term })
    .from(knowledgeChecks)
    .where(gte(sql`${knowledgeChecks.correct} * 3`, sql`${knowledgeChecks.total} * 2`));
  return new Set(rows.map((r) => r.term));
}

export type Topic = { topic: string; level: number; terms: { term: string; passed: boolean }[] };

/** A Level per topic (a glossary section): one for each of its terms with a passed Knowledge check. */
export function levels(entries: GlossaryEntry[], passed: Set<string>): Topic[] {
  const topics = new Map<string, Topic>();
  for (const e of entries) {
    const t = topics.get(e.section) ?? { topic: e.section, level: 0, terms: [] };
    topics.set(e.section, t);
    t.terms.push({ term: e.term, passed: passed.has(e.term) });
    if (passed.has(e.term)) t.level++;
  }
  return [...topics.values()];
}
