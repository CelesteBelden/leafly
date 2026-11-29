"use server";

import { refresh } from "next/cache";
import { getDb } from "@/server/db";
import { plaidEnv } from "@/server/plaid/client";
import { decideRecurring, type Decision } from "@/server/recurring";

const DECISIONS: Record<string, Decision | null> = { confirmed: "confirmed", dismissed: "dismissed", clear: null };

/** Confirms, dismisses or restores (clears the decision on) one detected Recurring charge. */
export async function decideRecurringAction(formData: FormData): Promise<void> {
  const key = String(formData.get("key") ?? "");
  const raw = String(formData.get("decision") ?? "");
  // merchantKey() only produces lowercase letters and single spaces.
  if (!/^[a-z]+( [a-z]+)*$/.test(key) || key.length > 200) return;
  if (!Object.hasOwn(DECISIONS, raw)) return;
  await decideRecurring(await getDb(), plaidEnv(), key, DECISIONS[raw]);
  refresh();
}
