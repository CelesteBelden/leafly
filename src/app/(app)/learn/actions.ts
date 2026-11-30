"use server";

import { getDb } from "@/server/db";
import { recordKnowledgeCheck } from "@/server/learning";

/** Records a finished Knowledge check: the choice picked first for each question. */
export async function recordKnowledgeCheckAction(lessonId: number, picks: number[]) {
  if (!Number.isSafeInteger(lessonId) || !Array.isArray(picks) || picks.length > 10 || !picks.every(Number.isInteger)) return null;
  return recordKnowledgeCheck(await getDb(), lessonId, picks);
}
