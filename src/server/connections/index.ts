import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull } from "drizzle-orm";
import { PlaidError } from "plaid";
import type { Db } from "../db";
import { accounts, connections, plaidPayloads } from "../db/schema";
import { plaidEnv, type Plaid, type PlaidEnvName } from "../plaid/client";
import type { Notifier } from "../notifier";
import type { SecretStore } from "../secret-store";

/**
 * Adding, listing and removing Connections. Callers must verify the PIN first: these
 * functions trust that they're only reached through `pinGuarded` actions.
 */
export type Deps = {
  db: Db;
  plaid: Plaid;
  secrets: SecretStore;
  now?: () => Date;
  /** The Plaid environment `plaid` talks to. Defaults to PLAID_ENV. */
  env?: PlaidEnvName;
  /** Where notifications go. Omitted means none are shown (they're still logged). */
  notifier?: Notifier;
};

export const envOf = (deps: Deps): PlaidEnvName => deps.env ?? plaidEnv();

/** Which Link settings a new Connection uses (docs/research/plaid-fidelity-and-quotes.md). */
export type ConnectionKind = "bank" | "investment";

/** A failure to show the owner as-is. `code` is Plaid's error_code, when Plaid caused it. */
export class ConnectionError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

const HISTORY_DAYS = 730; // 24 months: the maximum, and fixed once a Connection exists (docs/plan.md)
const SESSION_MS = 30 * 60 * 1000;

// Link tokens issued after a PIN check. Completing a Link needs one, so the public-token
// exchange can't be reached without the PIN. Single process, so memory is enough.
/** A new-Connection session, or an update-mode session (Re-authentication) for an existing one. */
type Session = { kind: ConnectionKind; expiresAt: number; updateConnectionId?: string };
const g = globalThis as typeof globalThis & { __leaflyLinkSessions?: Map<string, Session> };
const sessions = (g.__leaflyLinkSessions ??= new Map());

export const accessTokenSecret = (connectionId: string) => `plaid-access-${connectionId}`;

/** Creates a single-use link token for opening Plaid Link. */
export async function startLink(deps: Deps, kind: ConnectionKind): Promise<string> {
  const settings =
    kind === "bank"
      ? { products: ["transactions" as const] }
      : // Asking for Transactions on a brokerage can hide 401(k) and HSA Accounts in Link.
        { products: ["investments" as const], optional_products: ["transactions" as const] };
  const res = await plaidCall(() =>
    deps.plaid.link.createToken({
      client_name: "Leafly",
      language: "en",
      country_codes: ["US"],
      user: { client_user_id: "leafly-owner" },
      transactions: { days_requested: HISTORY_DAYS },
      ...settings,
    }),
  );
  const now = (deps.now?.() ?? new Date()).getTime();
  for (const [token, s] of sessions) if (s.expiresAt <= now) sessions.delete(token);
  sessions.set(res.link_token, { kind, expiresAt: now + SESSION_MS });
  return res.link_token;
}

/**
 * Finishes Plaid Link: checks for a duplicate before exchanging the public token (each new
 * access token permanently uses one of the Trial plan's 10 Connections), then stores the
 * access token in the secret store and the Connection's Accounts in the database.
 */
export async function completeLink(
  deps: Deps,
  input: { linkToken: string; publicToken: string; institutionId: string | null },
): Promise<{ connectionId: string; institutionName: string; accountsError?: string }> {
  const session = sessions.get(input.linkToken);
  sessions.delete(input.linkToken);
  if (!session || session.updateConnectionId || session.expiresAt <= (deps.now?.() ?? new Date()).getTime()) {
    throw new ConnectionError("This Link session has expired. Add the Connection again.");
  }

  if (input.institutionId) {
    const existing = await activeConnectionFor(deps.db, input.institutionId, envOf(deps));
    if (existing) {
      throw new ConnectionError(
        `${existing.institutionName} is already connected. If it has stopped syncing, use Re-authentication instead of linking it again.`,
      );
    }
  }

  const exchanged = await plaidCall(() => deps.plaid.item.exchangePublicToken({ public_token: input.publicToken }));
  const id = randomUUID();
  await deps.secrets.set(accessTokenSecret(id), exchanged.access_token);

  let institutionName: string;
  try {
    const item = await plaidCall(() => deps.plaid.item.get({ access_token: exchanged.access_token }));
    const institutionId = item.item.institution_id ?? input.institutionId ?? "unknown";
    institutionName =
      item.item.institution_name ??
      (await plaidCall(() => deps.plaid.institutions.getById({ institution_id: institutionId, country_codes: ["US"] })))
        .institution.name;

    await deps.db.insert(connections).values({
      id,
      plaidItemId: exchanged.item_id,
      institutionId,
      institutionName,
      kind: session.kind,
      plaidEnv: envOf(deps),
      consentExpiresAt: consentExpiry(item.item),
    });
    await deps.db.insert(plaidPayloads).values({ connectionId: id, endpoint: "/item/get", payload: item });
  } catch (e) {
    // The Connection was never saved: leave no orphaned token, and remove the Item at Plaid so
    // it stops billing. (The Trial plan slot is used either way.)
    await deps.plaid.item.remove({ access_token: exchanged.access_token }).catch(() => undefined);
    await deps.secrets.delete(accessTokenSecret(id));
    throw e;
  }

  // From here the Connection is saved. Losing it over a temporary failure would waste a slot,
  // so an Accounts failure is reported and the next Sync tries again.
  try {
    await refreshAccounts(deps, id);
    return { connectionId: id, institutionName };
  } catch (e) {
    if (!(e instanceof ConnectionError)) throw e;
    return { connectionId: id, institutionName, accountsError: e.message };
  }
}

/** Fetches the Connection's Accounts and Balances from Plaid and stores them. */
export async function refreshAccounts(deps: Deps, connectionId: string): Promise<void> {
  const accessToken = await requireToken(deps, connectionId);
  const res = await plaidCall(() => deps.plaid.accounts.get({ access_token: accessToken }));
  await deps.db.insert(plaidPayloads).values({ connectionId, endpoint: "/accounts/get", payload: res });
  await upsertAccounts(deps.db, connectionId, res.accounts, deps.now?.() ?? new Date());
}

/** A database handle or an open transaction on it. */
export type DbOrTx = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Inserts or updates Accounts (and their Balances) from any Plaid response that lists them. */
export async function upsertAccounts(
  db: DbOrTx,
  connectionId: string,
  list: Awaited<ReturnType<Plaid["accounts"]["get"]>>["accounts"],
  now: Date,
): Promise<void> {
  for (const a of list) {
    const row = {
      connectionId,
      name: a.name,
      officialName: a.official_name ?? null,
      mask: a.mask ?? null,
      type: a.type,
      subtype: a.subtype ?? null,
      currentBalance: toNumeric(a.balances.current),
      availableBalance: toNumeric(a.balances.available),
      isoCurrencyCode: a.balances.iso_currency_code ?? null,
      updatedAt: now,
    };
    await db
      .insert(accounts)
      .values({ id: a.account_id, ...row })
      .onConflictDoUpdate({ target: accounts.id, set: row });
  }
}

export type ConnectionWithAccounts = typeof connections.$inferSelect & {
  accounts: (typeof accounts.$inferSelect)[];
};

/** Every Connection that hasn't been removed, oldest first, with its Accounts. */
export async function listConnections(db: Db): Promise<ConnectionWithAccounts[]> {
  const rows = await db.select().from(connections).where(isNull(connections.removedAt)).orderBy(asc(connections.createdAt));
  return Promise.all(
    rows.map(async (c) => ({
      ...c,
      accounts: await db.select().from(accounts).where(eq(accounts.connectionId, c.id)).orderBy(asc(accounts.name)),
    })),
  );
}

/**
 * Removes a Connection at Plaid and deletes its access token. The row and its history stay,
 * marked removed (docs/adr/0006). On the Trial plan this does not free a Connection slot.
 */
export async function removeConnection(deps: Deps, connectionId: string): Promise<string> {
  const [conn] = await deps.db
    .select()
    .from(connections)
    .where(and(eq(connections.id, connectionId), isNull(connections.removedAt)));
  if (!conn) throw new ConnectionError("That Connection doesn't exist or was already removed.");
  if (conn.plaidEnv !== envOf(deps)) {
    throw new ConnectionError(
      `${conn.institutionName} is a ${conn.plaidEnv} Connection. Set PLAID_ENV=${conn.plaidEnv} in .env.local to remove it.`,
    );
  }

  const token = await deps.secrets.get(accessTokenSecret(connectionId));
  if (token) {
    try {
      await plaidCall(() => deps.plaid.item.remove({ access_token: token }));
    } catch (e) {
      // Already gone at Plaid is fine; anything else means it may still be active, so stop.
      if (!(e instanceof ConnectionError && (e.code === "ITEM_NOT_FOUND" || e.code === "INVALID_ACCESS_TOKEN"))) throw e;
    }
    await deps.secrets.delete(accessTokenSecret(connectionId));
  }
  await deps.db
    .update(connections)
    .set({ removedAt: deps.now?.() ?? new Date() })
    .where(eq(connections.id, connectionId));
  return conn.institutionName;
}

async function activeConnectionFor(db: Db, institutionId: string, env: PlaidEnvName) {
  const [row] = await db
    .select()
    .from(connections)
    .where(
      and(eq(connections.institutionId, institutionId), eq(connections.plaidEnv, env), isNull(connections.removedAt)),
    );
  return row;
}

export async function requireToken(deps: Deps, connectionId: string): Promise<string> {
  const token = await deps.secrets.get(accessTokenSecret(connectionId));
  if (!token) throw new ConnectionError("This Connection's access token is missing. Remove it and link it again.");
  return token;
}

export function toNumeric(n: number | null | undefined): string | null {
  return n === null || n === undefined ? null : String(n);
}

/**
 * Runs a Plaid call and turns its errors into a ConnectionError carrying only Plaid's error
 * code and message, never the request (which holds the secret).
 */
export async function plaidCall<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof PlaidError) {
      const body = (e.body ?? {}) as { error_code?: string; error_message?: string; display_message?: string | null };
      const text = body.display_message ?? body.error_message ?? `Plaid request failed (HTTP ${e.statusCode ?? "?"})`;
      throw new ConnectionError(body.error_code ? `${text} [${body.error_code}]` : text, body.error_code);
    }
    throw e;
  }
}

const consentExpiry = (item: { consent_expiration_time?: string | null }) =>
  item.consent_expiration_time ? new Date(item.consent_expiration_time) : null;

/**
 * Re-authentication: a single-use link token that opens Plaid Link in update mode for an
 * existing Connection. Update mode repairs the same Item, so it never uses up a Connection.
 */
export async function startUpdateLink(deps: Deps, connectionId: string): Promise<string> {
  const [conn] = await deps.db
    .select()
    .from(connections)
    .where(and(eq(connections.id, connectionId), isNull(connections.removedAt)));
  if (!conn) throw new ConnectionError("That Connection doesn't exist or was removed.");
  if (conn.plaidEnv !== envOf(deps)) {
    throw new ConnectionError(`${conn.institutionName} is a ${conn.plaidEnv} Connection. Set PLAID_ENV=${conn.plaidEnv} to Re-authenticate it.`);
  }
  const accessToken = await requireToken(deps, connectionId);
  const res = await plaidCall(() =>
    deps.plaid.link.createToken({
      client_name: "Leafly",
      language: "en",
      country_codes: ["US"],
      user: { client_user_id: "leafly-owner" },
      access_token: accessToken,
    }),
  );
  const now = (deps.now?.() ?? new Date()).getTime();
  sessions.set(res.link_token, { kind: conn.kind as ConnectionKind, expiresAt: now + SESSION_MS, updateConnectionId: connectionId });
  return res.link_token;
}

/**
 * Finishes Re-authentication. Update mode keeps the same access token, so there's nothing to
 * exchange: clear the error and refresh the consent expiry. The caller then Syncs.
 */
export async function completeUpdateLink(deps: Deps, linkToken: string): Promise<{ connectionId: string; institutionName: string }> {
  const session = sessions.get(linkToken);
  sessions.delete(linkToken);
  if (!session?.updateConnectionId || session.expiresAt <= (deps.now?.() ?? new Date()).getTime()) {
    throw new ConnectionError("This Re-authentication session has expired. Try again.");
  }
  const connectionId = session.updateConnectionId;
  const accessToken = await requireToken(deps, connectionId);
  const item = await plaidCall(() => deps.plaid.item.get({ access_token: accessToken }));
  await deps.db.insert(plaidPayloads).values({ connectionId, endpoint: "/item/get", payload: item });
  const [conn] = await deps.db
    .update(connections)
    .set({ health: "ok", lastError: null, lastErrorCode: null, consecutiveFailures: 0, consentExpiresAt: consentExpiry(item.item) })
    .where(eq(connections.id, connectionId))
    .returning();
  return { connectionId, institutionName: conn.institutionName };
}
