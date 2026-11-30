"use server";

import { refresh } from "next/cache";
import { getDb } from "@/server/db";
import { IpsError } from "@/server/ips";
import { pinGuarded, type PinFormState } from "@/server/pin/guard";
import { acceptPolicySuggestion, compare, readIpsText, rejectPolicySuggestion, savePolicyRevision, type Comparison } from "@/server/policy";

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

const acceptGuarded = pinGuarded(
  getDb,
  async (formData, db) => {
    await acceptPolicySuggestion(db, Number(formData.get("suggestionId")));
    refresh();
    return "Saved. This is now your IPS, and the earlier version is in its history.";
  },
  [IpsError],
);

/** PIN-guarded: saves Claude's Suggested Policy revision as the IPS (docs/adr/0013). */
export async function acceptSuggestionAction(prev: PinFormState, formData: FormData): Promise<PinFormState> {
  return acceptGuarded(prev, formData);
}

/** Rejects a Suggested Policy revision. No PIN: rejecting changes nothing. */
export async function rejectSuggestionAction(id: number): Promise<{ error?: string }> {
  try {
    await rejectPolicySuggestion(await getDb(), Number(id));
    refresh();
    return {};
  } catch (e) {
    if (e instanceof IpsError) return { error: e.message };
    throw e;
  }
}
