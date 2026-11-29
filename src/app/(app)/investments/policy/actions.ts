"use server";

import { refresh } from "next/cache";
import { getDb } from "@/server/db";
import { IpsError } from "@/server/ips";
import { pinGuarded, type PinFormState } from "@/server/pin/guard";
import { compare, readIpsText, savePolicyRevision, type Comparison } from "@/server/policy";

export type PreviewState = { ok: true; comparison: Comparison } | { ok: false; error: string };

/** The before-and-after comparison for a draft Policy revision; an error if it wouldn't parse. */
export async function previewRevisionAction(text: string): Promise<PreviewState> {
  try {
    return { ok: true, comparison: compare(await readIpsText(), String(text)) };
  } catch (e) {
    if (e instanceof IpsError) return { ok: false, error: e.message };
    throw e;
  }
}

const saveGuarded = pinGuarded(
  getDb,
  async (formData, db) => {
    await savePolicyRevision(db, String(formData.get("text") ?? ""), String(formData.get("note") ?? ""));
    refresh();
    return "Saved. Your IPS is updated, and the earlier version is in its history.";
  },
  [IpsError],
);

/** PIN-guarded: saves a Policy revision. */
export async function saveRevisionAction(prev: PinFormState, formData: FormData): Promise<PinFormState> {
  return saveGuarded(prev, formData);
}
