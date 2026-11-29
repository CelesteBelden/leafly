"use server";

import { refresh } from "next/cache";
import { getDb, type Db } from "@/server/db";
import {
  completeLink,
  ConnectionError,
  removeConnection,
  startLink,
  type Deps,
} from "@/server/connections";
import { getPlaid, PlaidConfigError } from "@/server/plaid/client";
import { pinGuarded, type PinFormState } from "@/server/pin/guard";
import { getSecretStore } from "@/server/secret-store";
import { syncAll, syncConnection, type ConnectionSyncResult } from "@/server/sync";

const deps = (db: Db): Deps => ({ db, plaid: getPlaid(), secrets: getSecretStore() });
const userFacing = [ConnectionError, PlaidConfigError];

const startLinkGuarded = pinGuarded(
  getDb,
  async (formData, db) => {
    const kind = formData.get("kind") === "investment" ? "investment" : "bank";
    const linkToken = await startLink(deps(db), kind);
    return { message: "Opening Plaid Link…", data: { linkToken } };
  },
  userFacing,
);

/** PIN-guarded: creates a single-use link token for Plaid Link. */
export async function startLinkAction(prev: PinFormState, formData: FormData): Promise<PinFormState> {
  return startLinkGuarded(prev, formData);
}

export type CompleteLinkResult = { ok: boolean; message: string };

/**
 * Finishes Plaid Link. No PIN prompt here: the single-use link token, which only a
 * PIN-guarded action can create, is the proof.
 */
export async function completeLinkAction(
  linkToken: string,
  publicToken: string,
  institutionId: string | null,
): Promise<CompleteLinkResult> {
  try {
    const d = deps(await getDb());
    const result = await completeLink(d, { linkToken, publicToken, institutionId });
    // First Sync right away. Plaid may still be building the history; later Syncs pick up the rest.
    const sync = await syncConnection(d, result.connectionId);
    refresh();
    if (result.accountsError) {
      return { ok: true, message: `${result.institutionName} is connected, but its Accounts couldn't be fetched yet (${result.accountsError}). The next Sync will try again.` };
    }
    return { ok: true, message: `${result.institutionName} is connected. ${describeSync(sync)}` };
  } catch (e) {
    if (userFacing.some((E) => e instanceof E)) return { ok: false, message: (e as Error).message };
    throw e;
  }
}

function describeSync(r: ConnectionSyncResult): string {
  if (!r.ok) return `Sync failed: ${r.error}`;
  const parts: string[] = [];
  if (r.historyStatus !== "NO_TRANSACTIONS") {
    const changes = `Transactions: ${r.added} new, ${r.modified} updated, ${r.removed} removed.`;
    parts.push(
      r.historyStatus === "HISTORICAL_UPDATE_COMPLETE"
        ? changes
        : `${changes} Plaid is still gathering older history; Sync again in a minute.`,
    );
  }
  if (r.investments?.status === "ok") {
    parts.push(`${r.investments.holdings} Holdings, ${r.investments.investmentTransactions} investment Transactions.`);
  } else if (r.investments?.status === "preparing") {
    parts.push("Plaid is still preparing the investment data; Sync again in a minute.");
  }
  return parts.length > 0 ? parts.join(" ") : "Nothing to sync.";
}

export type SyncNowState = { status: "idle" } | { status: "done"; ok: boolean; message: string };

/** Syncs every Connection now. No PIN: Sync only reads from Plaid. */
export async function syncNowAction(): Promise<SyncNowState> {
  try {
    const results = await syncAll(deps(await getDb()));
    refresh();
    if (results.length === 0) return { status: "done", ok: true, message: "No Connections to sync." };
    return {
      status: "done",
      ok: results.every((r) => r.ok),
      message: results.map((r) => `${r.institutionName}: ${describeSync(r)}`).join(" "),
    };
  } catch (e) {
    if (userFacing.some((E) => e instanceof E)) return { status: "done", ok: false, message: (e as Error).message };
    throw e;
  }
}

const removeGuarded = pinGuarded(
  getDb,
  async (formData, db) => {
    const name = await removeConnection(deps(db), String(formData.get("connectionId") ?? ""));
    refresh();
    return `${name} was removed. Its history is kept.`;
  },
  userFacing,
);

/** PIN-guarded: removes a Connection at Plaid and deletes its access token. */
export async function removeConnectionAction(prev: PinFormState, formData: FormData): Promise<PinFormState> {
  return removeGuarded(prev, formData);
}
