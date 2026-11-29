"use server";

import { refresh } from "next/cache";
import { getAiRunner } from "@/server/ai-runner";
import { getDb } from "@/server/db";
import { lookupSlug } from "@/server/glossary";
import { recordKnowledgeCheck } from "@/server/learning";
import { writeLesson } from "@/server/lessons";
import { plaidEnv } from "@/server/plaid/client";

/** Has Claude write (or write again) the Lesson for a glossary term. Takes about a minute. */
export async function writeLessonAction(slug: string): Promise<{ error?: string }> {
  const entry = lookupSlug(String(slug));
  if (!entry) return { error: "That term isn't in the glossary." };
  try {
    await writeLesson(await getDb(), plaidEnv(), entry, getAiRunner());
  } catch (e) {
    return { error: (e as Error).message };
  }
  refresh();
  return {};
}

/** Records a finished Knowledge check: the choice picked first for each question. */
export async function recordKnowledgeCheckAction(lessonId: number, picks: number[]) {
  if (!Number.isSafeInteger(lessonId) || !Array.isArray(picks) || picks.length > 10 || !picks.every(Number.isInteger)) return null;
  return recordKnowledgeCheck(await getDb(), lessonId, picks);
}
