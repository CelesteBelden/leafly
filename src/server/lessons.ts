import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { AiRunner } from "./ai-runner";
import type { Db } from "./db";
import { lessons } from "./db/schema";
import type { GlossaryEntry } from "./glossary";

/**
 * A Lesson's parts, in the fixed order the Lesson page draws them (GLOSSARY.md, Lesson). What
 * goes in each part is the teaching skill's job (skills/leafly-teaching).
 */
export const LessonSchema = z.object({
  tldr: z.string().min(1).describe("One or two sentences: what the term means and why it matters to the owner"),
  analogy: z.string().min(1).describe("Explain like I'm 5: an everyday analogy, two to four sentences"),
  diagram: z.string().min(1).describe("Mermaid source, without code fences"),
  yourNumbers: z.string().min(1).describe("Markdown applying the term to the owner's real data"),
  knowledgeCheck: z
    .array(
      z.object({
        question: z.string().min(1),
        choices: z.array(z.string().min(1)).min(3).max(4),
        answer: z.number().int().min(0).describe("Index of the correct choice, from 0"),
        explanation: z.string().min(1),
      }),
    )
    .length(3),
});

export type Lesson = z.infer<typeof LessonSchema>;
export type StoredLesson = { id: number; lesson: Lesson; createdAt: Date };

/** Checks Claude's Lesson, including that every answer points at a choice. */
export function parseLesson(data: unknown): Lesson | null {
  const r = LessonSchema.safeParse(data);
  if (!r.success || r.data.knowledgeCheck.some((q) => q.answer >= q.choices.length)) return null;
  return r.data;
}

/** The newest Lesson for a term, if one was written. */
export async function latestLesson(db: Db, env: string, term: string): Promise<StoredLesson | null> {
  const [row] = await db
    .select()
    .from(lessons)
    .where(and(eq(lessons.plaidEnv, env), eq(lessons.term, term)))
    .orderBy(desc(lessons.createdAt), desc(lessons.id))
    .limit(1);
  const lesson = row && parseLesson(row.content);
  return lesson ? { id: row.id, lesson, createdAt: row.createdAt } : null;
}

// One write per term at a time, so a double click or a second tab doesn't start another run.
const g = globalThis as typeof globalThis & { __leaflyLessonWrites?: Map<string, Promise<void>> };
const writing = (g.__leaflyLessonWrites ??= new Map());

/** Has Claude write a Lesson for a glossary term with the owner's current numbers, and stores it. */
export function writeLesson(db: Db, env: string, entry: GlossaryEntry, runner: AiRunner): Promise<void> {
  const key = `${env}|${entry.term}`;
  const running = writing.get(key);
  if (running) return running;
  const job = (async () => {
    const { data } = await runner.run({
      prompt: `Write the Lesson for the glossary term "${entry.term}" (topic: ${entry.section}).\n\nLeafly's glossary defines it as: ${entry.definition}\n\nFollow "Writing a Lesson" in your teaching guide, and use the leafly tools for the owner's own numbers.`,
      schema: z.toJSONSchema(LessonSchema, { target: "draft-07" }), // the CLI validates draft-07, not 2020-12
    });
    const lesson = parseLesson(data);
    if (!lesson) throw new Error("Claude's Lesson didn't have every part. Try again.");
    await db.insert(lessons).values({ plaidEnv: env, term: entry.term, content: lesson });
  })().finally(() => writing.delete(key));
  writing.set(key, job);
  return job;
}
