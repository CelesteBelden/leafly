"use server";

import { getAiRunner } from "@/server/ai-runner";
import { ASSET_CLASSES } from "@/server/asset-classes";
import { getDb } from "@/server/db";
import { IpsError, loadIps } from "@/server/ips";
import { getNotifier } from "@/server/notifier";
import { plaidEnv } from "@/server/plaid/client";
import { generateProposal, ProposalError, type Scope } from "@/server/proposals";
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
