"use server";

import { refresh } from "next/cache";
import { getDb } from "@/server/db";
import { pinGuarded, type PinFormState } from "@/server/pin/guard";
import { plaidEnv } from "@/server/plaid/client";
import { approveProposal, ProposalError, rejectProposal } from "@/server/proposals";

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
