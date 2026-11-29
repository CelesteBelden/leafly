"use server";

import { refresh } from "next/cache";
import { getAiRunner } from "@/server/ai-runner";
import { ASSET_CLASSES } from "@/server/asset-classes";
import { getDb } from "@/server/db";
import { IpsError, loadIps } from "@/server/ips";
import { getNotifier } from "@/server/notifier";
import { pinGuarded, type PinFormState } from "@/server/pin/guard";
import { plaidEnv } from "@/server/plaid/client";
import { approveProposal, generateProposal, ProposalError, rejectProposal, type Scope } from "@/server/proposals";
import { getQuoteProvider, QuoteError } from "@/server/quotes";

export type GenerateState = { status: "idle" | "error"; message?: string } | { status: "ok"; id: number };

/** Has Claude draft a Proposal for the whole Portfolio or one Asset class. Takes a minute or two. */
export async function generateProposalAction(scope: string): Promise<GenerateState> {
  if (scope !== "portfolio" && !ASSET_CLASSES.includes(scope as never)) return { status: "error", message: "Unknown Asset class." };
  try {
    const ips = await loadIps();
    const id = await generateProposal({ db: await getDb(), runner: getAiRunner(), quotes: getQuoteProvider(), notifier: getNotifier() }, plaidEnv(), scope as Scope, ips);
    return { status: "ok", id };
  } catch (e) {
    if (e instanceof ProposalError || e instanceof QuoteError || e instanceof IpsError) return { status: "error", message: e.message };
    return { status: "error", message: e instanceof Error ? e.message : "Claude couldn't draft a Proposal." };
  }
}

const approveGuarded = pinGuarded(
  getDb,
  async (formData, db) => {
    await approveProposal(db, plaidEnv(), Number(formData.get("proposalId")));
    refresh();
    return "Approved. Place each Order ticket below at Fidelity.";
  },
  [ProposalError],
);

/** PIN-guarded: the owner's Approval of an Actionable proposal, which produces its Order tickets. */
export async function approveProposalAction(prev: PinFormState, formData: FormData): Promise<PinFormState> {
  return approveGuarded(prev, formData);
}

/** Rejects a Proposal. No PIN: rejecting can't move money. */
export async function rejectProposalAction(id: number): Promise<{ error?: string }> {
  try {
    await rejectProposal(await getDb(), plaidEnv(), Number(id));
    refresh();
    return {};
  } catch (e) {
    if (e instanceof ProposalError) return { error: e.message };
    throw e;
  }
}
