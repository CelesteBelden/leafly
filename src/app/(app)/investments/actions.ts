"use server";

import { refresh } from "next/cache";
import { getDb } from "@/server/db";
import { confirmFundFacts, FundFactsError, saveFundFacts } from "@/server/fund-facts";
import { ASSET_CLASSES, assetClassSlug } from "@/server/asset-classes";

export type FundFormState = { status: "idle" | "ok" | "error"; message?: string };

const fail = (e: unknown): FundFormState => {
  if (e instanceof FundFactsError) return { status: "error", message: e.message };
  throw e;
};

/** Confirms Claude's figures for one Fund as they are. */
export async function confirmFundAction(securityId: string): Promise<FundFormState> {
  try {
    await confirmFundFacts(await getDb(), String(securityId));
    refresh();
    return { status: "ok", message: "Confirmed." };
  } catch (e) {
    return fail(e);
  }
}

/** Saves the owner's own figures for one Fund, which confirms them. */
export async function saveFundAction(_prev: FundFormState, formData: FormData): Promise<FundFormState> {
  const num = (k: string) => {
    const v = String(formData.get(k) ?? "").trim();
    return v === "" ? null : Number(v);
  };
  const percents = Object.fromEntries(ASSET_CLASSES.map((c) => [c, num(`pct-${assetClassSlug(c)}`) ?? 0]));
  try {
    await saveFundFacts(await getDb(), String(formData.get("securityId") ?? ""), percents, num("expenseRatio"), formData.get("broadIndex") === "1");
    refresh();
    return { status: "ok", message: "Saved and confirmed." };
  } catch (e) {
    return fail(e);
  }
}
