"use server";

import { refresh } from "next/cache";
import { getDb } from "@/server/db";
import { plaidEnv } from "@/server/plaid/client";
import { markExpected, setThreshold } from "@/server/unusual";

/** Marks one Unusual charge as expected (the Dashboard's list). */
export async function markExpectedAction(formData: FormData): Promise<void> {
  const id = String(formData.get("id") ?? "");
  if (!id || id.length > 200) return;
  await markExpected(await getDb(), plaidEnv(), id);
  refresh();
}

export type ThresholdState = { status: "idle" | "ok" | "error"; message?: string };

/** Sets the Unusual charge threshold from Settings; empty turns it off. */
export async function setThresholdAction(_prev: ThresholdState, formData: FormData): Promise<ThresholdState> {
  const raw = String(formData.get("threshold") ?? "").replace(/[$,\s]/g, "");
  const dollars = raw === "" ? null : Number(raw);
  if (dollars !== null && !(Number.isFinite(dollars) && dollars > 0 && dollars <= 10_000_000)) {
    return { status: "error", message: "Enter an amount in dollars, such as 500, or leave it empty to turn this off." };
  }
  await setThreshold(await getDb(), dollars);
  refresh();
  return {
    status: "ok",
    message: dollars === null ? "Turned off: only unfamiliar merchants are flagged." : `Saved: charges over $${dollars.toLocaleString("en-US")} are flagged.`,
  };
}
