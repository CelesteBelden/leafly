import { PlaidClient, PlaidEnvironment } from "plaid";

/** The slice of the Plaid client Leafly uses, so tests can pass a fake. */
export type Plaid = Pick<PlaidClient, "link" | "item" | "accounts" | "institutions" | "sandbox">;

export type PlaidEnvName = "sandbox" | "production";

/** Which Plaid environment `.env.local` selects. Defaults to sandbox. */
export function plaidEnv(): PlaidEnvName {
  return process.env.PLAID_ENV === "production" ? "production" : "sandbox";
}

/** Plaid isn't configured; the message tells the owner what to set. */
export class PlaidConfigError extends Error {}

let client: PlaidClient | undefined;

/**
 * The Plaid client, configured from PLAID_CLIENT_ID, PLAID_SECRET and PLAID_ENV in `.env.local`.
 * Plaid errors can carry request headers, which include the secret: log only their message
 * and body, never the whole error object.
 */
export function getPlaid(): Plaid {
  if (client) return client;
  const clientId = process.env.PLAID_CLIENT_ID;
  const secret = process.env.PLAID_SECRET;
  if (!clientId || !secret) {
    throw new PlaidConfigError("Plaid isn't set up: add PLAID_CLIENT_ID and PLAID_SECRET to .env.local (see .env.example).");
  }
  client = new PlaidClient({
    environment: plaidEnv() === "production" ? PlaidEnvironment.Production : PlaidEnvironment.Sandbox,
    clientId,
    secret,
    timeoutInSeconds: 30,
  });
  return client;
}
