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
    const result = await completeLink(deps(await getDb()), { linkToken, publicToken, institutionId });
    refresh();
    return result.accountsError
      ? { ok: true, message: `${result.institutionName} is connected, but its Accounts couldn't be fetched yet (${result.accountsError}). The next Sync will try again.` }
      : { ok: true, message: `${result.institutionName} is connected.` };
  } catch (e) {
    if (userFacing.some((E) => e instanceof E)) return { ok: false, message: (e as Error).message };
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
