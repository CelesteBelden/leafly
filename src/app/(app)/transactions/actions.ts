"use server";

import { refresh } from "next/cache";
import { CategoryError, changeCategory } from "@/server/categories";
import { getAiRunner } from "@/server/ai-runner";
import { getDb } from "@/server/db";
import { plaidEnv } from "@/server/plaid/client";
import { decideSuggestion, suggestRules } from "@/server/rule-suggestions";

export type CategoryFormState = { status: "idle" | "ok" | "error"; message?: string };

/** Re-categorises one Transaction, or saves a Categorization rule when "rule" is ticked. */
export async function changeCategoryAction(_prev: CategoryFormState, formData: FormData): Promise<CategoryFormState> {
  const text = (k: string) => String(formData.get(k) ?? "");
  try {
    const message = await changeCategory(await getDb(), {
      id: text("id"),
      category: text("category"),
      contains: formData.get("rule") === "1" ? text("contains") : undefined,
    });
    refresh();
    return { status: "ok", message };
  } catch (e) {
    if (e instanceof CategoryError) return { status: "error", message: e.message };
    throw e;
  }
}

/** Asks Claude to suggest Categorization rules. Takes about a minute. */
export async function suggestRulesAction(): Promise<CategoryFormState> {
  try {
    const n = await suggestRules(await getDb(), plaidEnv(), getAiRunner());
    refresh();
    return { status: "ok", message: n ? `Claude suggested ${n} rule${n === 1 ? "" : "s"}.` : "Claude found nothing that needs a new rule." };
  } catch (e) {
    return { status: "error", message: e instanceof Error ? e.message : "Claude couldn't suggest rules." };
  }
}

/** Accepts or rejects one suggested Categorization rule. */
export async function decideSuggestionAction(id: number, accept: boolean): Promise<CategoryFormState> {
  if (!Number.isSafeInteger(id)) return { status: "error", message: "Unknown suggestion." };
  try {
    const message = await decideSuggestion(await getDb(), plaidEnv(), id, accept === true);
    refresh();
    return { status: "ok", message };
  } catch (e) {
    if (e instanceof CategoryError) return { status: "error", message: e.message };
    throw e;
  }
}
