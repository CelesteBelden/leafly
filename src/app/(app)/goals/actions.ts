"use server";

import { refresh } from "next/cache";
import { getDb } from "@/server/db";
import { acceptGoal, addGoal, GoalError, listGoals, rejectGoal, stopGoal, suggestionCard, updateGoal, type SuggestionCard } from "@/server/goals";
import { plaidEnv } from "@/server/plaid/client";

export type GoalFormState = { status: "idle" | "ok" | "error"; message?: string };

async function attempt(f: () => Promise<string>): Promise<GoalFormState> {
  try {
    const message = await f();
    refresh();
    return { status: "ok", message };
  } catch (e) {
    if (e instanceof GoalError) return { status: "error", message: e.message };
    throw e;
  }
}

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const optionalNumber = (f: FormData, k: string) => (text(f, k) === "" ? null : Number(text(f, k)));

/** The owner adds a Goal; it's tracked from today. */
export async function addGoalAction(_prev: GoalFormState, f: FormData): Promise<GoalFormState> {
  return attempt(async () => {
    await addGoal(await getDb(), plaidEnv(), {
      name: text(f, "name"),
      measure: text(f, "measure"),
      accountIds: f.getAll("accountIds").map(String),
      category: text(f, "category") || null,
      months: optionalNumber(f, "months"),
      target: Number(text(f, "target") || NaN),
      targetDate: text(f, "targetDate") || null,
      reason: text(f, "reason"),
    });
    return `Tracking “${text(f, "name")}” from today.`;
  });
}

/** Changes a tracked Goal's name, target or Target date. */
export async function updateGoalAction(_prev: GoalFormState, f: FormData): Promise<GoalFormState> {
  return attempt(async () => {
    await updateGoal(await getDb(), plaidEnv(), Number(text(f, "id")), {
      name: text(f, "name"),
      target: Number(text(f, "target") || NaN),
      targetDate: text(f, "targetDate") || null,
    });
    return "Saved.";
  });
}

/** The owner's decision on a Suggested goal (docs/adr/0011). */
export async function decideGoalAction(id: number, accept: boolean): Promise<GoalFormState> {
  return attempt(async () => {
    const db = await getDb();
    if (accept) await acceptGoal(db, plaidEnv(), id);
    else await rejectGoal(db, plaidEnv(), id);
    return accept ? "Accepted. It's tracked on the Goals page from today." : "Rejected.";
  });
}

/** Stops tracking a Goal. */
export async function stopGoalAction(id: number): Promise<GoalFormState> {
  return attempt(async () => {
    await stopGoal(await getDb(), plaidEnv(), id);
    return "Stopped tracking it.";
  });
}

/** The Suggested goals Claude submitted since a time, for the AI panel to show under its reply. */
export async function suggestionsSinceAction(since: string): Promise<SuggestionCard[]> {
  const from = new Date(since);
  if (Number.isNaN(from.getTime())) return [];
  return (await listGoals(await getDb(), plaidEnv()))
    .filter((g) => g.status === "suggested" && g.createdAt >= from)
    .reverse()
    .map(suggestionCard);
}
