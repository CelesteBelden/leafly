"use server";

import { refresh } from "next/cache";
import { removeBudget, setBudget } from "@/server/budgets";
import { CategoryError } from "@/server/categories";
import { getDb } from "@/server/db";
import { plaidEnv } from "@/server/plaid/client";

export type BudgetFormState = { status: "idle" | "ok" | "error"; message?: string };

/** Sets or changes one Category's monthly Budget. */
export async function setBudgetAction(_prev: BudgetFormState, formData: FormData): Promise<BudgetFormState> {
  try {
    const b = await setBudget(await getDb(), plaidEnv(), String(formData.get("category") ?? ""), Number(formData.get("monthly")));
    refresh();
    return { status: "ok", message: `${b.category}: ${b.monthly.toLocaleString("en-US", { style: "currency", currency: "USD" })} a month.` };
  } catch (e) {
    if (e instanceof CategoryError) return { status: "error", message: e.message };
    throw e;
  }
}

/** Removes one Category's Budget. */
export async function removeBudgetAction(formData: FormData): Promise<void> {
  await removeBudget(await getDb(), plaidEnv(), String(formData.get("category") ?? ""));
  refresh();
}
