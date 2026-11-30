import { and, eq, isNull } from "drizzle-orm";
import { ConnectionError, envOf, plaidCall, requireToken, type Deps } from "../connections";
import { appSettings, connections } from "../db/schema";
import type { Scheduler } from "../scheduler";
import { syncAll, type ConnectionSyncResult } from "./index";

export const HOURLY_MS = 60 * 60 * 1000;
/** Opening the app syncs only if the last Sync is older than this. */
export const STALE_MS = 5 * 60 * 1000;

const LAST_RUN_KEY = "last-sync-all";

/**
 * Syncs every Connection, records when, then asks Plaid to check each bank for anything newer
 * (/transactions/refresh). The refresh is asynchronous, so what it finds arrives on the next
 * Sync: hourly, that keeps data at most about an hour behind the bank. /investments/refresh is
 * capped at 20 a day per Connection, so only Sync now calls it (refreshInvestments).
 */
export async function syncEverything(deps: Deps): Promise<ConnectionSyncResult[]> {
  const results = await syncAll(deps);
  const now = deps.now?.() ?? new Date();
  await deps.db
    .insert(appSettings)
    .values({ key: LAST_RUN_KEY, value: now.toISOString() })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: now.toISOString(), updatedAt: now } });
  await requestFreshTransactions(deps, results);
  return results;
}

/** Runs `syncEverything` unless the last run was within `staleMs`. Returns null when skipped. */
export async function syncIfStale(deps: Deps, staleMs = STALE_MS): Promise<ConnectionSyncResult[] | null> {
  const [row] = await deps.db.select().from(appSettings).where(eq(appSettings.key, LAST_RUN_KEY));
  const now = (deps.now?.() ?? new Date()).getTime();
  if (row && now - new Date(row.value as string).getTime() < staleMs) return null;
  return syncEverything(deps);
}

// Codes that just mean "no Transactions product here" or "refresh isn't enabled for this team".
const QUIET = new Set(["PRODUCTS_NOT_SUPPORTED", "INVALID_PRODUCT", "PRODUCT_NOT_ENABLED", "ADDITIONAL_CONSENT_REQUIRED"]);

async function requestFreshTransactions(deps: Deps, results: ConnectionSyncResult[]): Promise<void> {
  const synced = new Set(results.filter((r) => r.ok && r.historyStatus !== "NO_TRANSACTIONS").map((r) => r.connectionId));
  const list = await deps.db
    .select()
    .from(connections)
    .where(and(isNull(connections.removedAt), eq(connections.plaidEnv, envOf(deps))));
  for (const c of list.filter((c) => synced.has(c.id))) {
    try {
      const accessToken = await requireToken(deps, c.id);
      await plaidCall(() => deps.plaid.transactions.refresh({ access_token: accessToken }));
    } catch (e) {
      if (!(e instanceof ConnectionError)) throw e;
      // Only Plaid's code is logged: never the request, which carries the secret.
      if (!(e.code && QUIET.has(e.code))) console.warn(`[leafly] refresh skipped for ${c.institutionName}: ${e.code ?? e.message}`);
    }
  }
}

export type InvestmentsRefreshResult = { institutionName: string; ok: true } | { institutionName: string; ok: false; code: string };

/**
 * Asks each investment Connection's Institution for its newest Holdings and investment
 * Transactions (/investments/refresh). Only Sync now calls this, never the hourly Sync: Plaid
 * caps it at 20 a day per Connection. It's synchronous, so the Sync that follows reads the
 * fresh data. Institutions that don't support it say so, and Plaid still updates them daily.
 */
export async function refreshInvestments(deps: Deps): Promise<InvestmentsRefreshResult[]> {
  const list = await deps.db
    .select()
    .from(connections)
    .where(and(isNull(connections.removedAt), eq(connections.plaidEnv, envOf(deps)), eq(connections.kind, "investment")));
  const results: InvestmentsRefreshResult[] = [];
  for (const c of list) {
    try {
      const accessToken = await requireToken(deps, c.id);
      await plaidCall(() => deps.plaid.investments.refresh({ access_token: accessToken }));
      results.push({ institutionName: c.institutionName, ok: true });
    } catch (e) {
      if (!(e instanceof ConnectionError)) throw e;
      // Only Plaid's code is logged: never the request, which carries the secret.
      console.warn(`[leafly] investments refresh skipped for ${c.institutionName}: ${e.code ?? e.message}`);
      results.push({ institutionName: c.institutionName, ok: false, code: e.code ?? e.message });
    }
  }
  return results;
}

const g = globalThis as typeof globalThis & { __leaflyHourlySync?: () => void };

/**
 * Starts the hourly Sync once per server process. Timers don't run while Windows sleeps, so
 * this is "hourly while the PC is awake"; the first tick after waking catches up.
 * Returns a stop function.
 */
export function startHourlySync(scheduler: Scheduler, getDeps: () => Promise<Deps>, intervalMs = HOURLY_MS): () => void {
  g.__leaflyHourlySync ??= scheduler.every("hourly-sync", intervalMs, async () => {
    const results = await syncEverything(await getDeps());
    const failed = results.filter((r) => !r.ok);
    if (failed.length > 0) console.warn(`[leafly] hourly Sync: ${failed.length} Connection(s) failed`);
  });
  const stop = g.__leaflyHourlySync;
  return () => {
    stop();
    g.__leaflyHourlySync = undefined;
  };
}
