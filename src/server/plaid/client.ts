import { PlaidClient, PlaidEnvironment } from "plaid";

/** The slice of the Plaid client Leafly uses, so tests can pass a fake. */
export type Plaid = Pick<
  PlaidClient,
  "link" | "item" | "accounts" | "institutions" | "sandbox" | "transactions" | "investments"
>;

export type PlaidEnvName = "sandbox" | "production";

/** Plaid isn't configured; the message tells the owner what to set. */
export class PlaidConfigError extends Error {}

/**
 * Which Plaid environment `.env.local` selects. Unset means sandbox. Any other value must be
 * exactly `sandbox` or `production` (case and surrounding quotes or spaces are forgiven).
 * Anything else is an error rather than a silent fallback, so a typo can never quietly
 * send you to the wrong environment.
 */
export function plaidEnv(raw: string | undefined = process.env.PLAID_ENV): PlaidEnvName {
  if (raw === undefined || raw.trim() === "") return "sandbox";
  const value = raw.trim().replace(/^["']|["']$/g, "").toLowerCase();
  if (value === "sandbox" || value === "production") return value;
  throw new PlaidConfigError(`PLAID_ENV must be "sandbox" or "production" in .env.local (it's set to something else).`);
}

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
