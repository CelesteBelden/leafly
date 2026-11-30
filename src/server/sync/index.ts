import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  ConnectionError,
  envOf,
  plaidCall,
  requireToken,
  upsertAccounts,
  type Deps,
} from "../connections";
import { categorizeAll } from "../categories";
import { recordSnapshot } from "../net-worth";
import { flagUnusual } from "../unusual";
import { reconcile } from "../reconciliation";
import { checkGoals } from "../goals";
import { connections, plaidPayloads, transactions } from "../db/schema";
import type { Db } from "../db";
import type { Plaid } from "../plaid/client";
import { pullInvestments, type InvestmentsSyncResult } from "./investments";
import { checkConsentExpiry, recordSyncOutcome } from "./health";

type SyncPage = Awaited<ReturnType<Plaid["transactions"]["sync"]>>;
type PlaidTransaction = SyncPage["added"][number];

export type ConnectionSyncResult =
  | {
      connectionId: string;
      institutionName: string;
      ok: true;
      added: number;
      modified: number;
      removed: number;
      /** Plaid's progress on pulling history; anything but HISTORICAL_UPDATE_COMPLETE means more is coming. */
      historyStatus: string;
      /** Only for Connections linked as investments. */
      investments?: InvestmentsSyncResult;
    }
  | { connectionId: string; institutionName: string; ok: false; error: string; code?: string };

const PAGE_SIZE = 500;
const MAX_RESTARTS = 3;

// Plaid codes that mean "this Connection has no Transactions product", for example a
// brokerage linked with Investments only. Not an error worth showing.
const NO_TRANSACTIONS = new Set(["PRODUCTS_NOT_SUPPORTED", "INVALID_PRODUCT", "PRODUCT_NOT_ENABLED", "ADDITIONAL_CONSENT_REQUIRED"]);

// One Sync at a time per process, so the Sync button and the hourly Sync can't interleave.
let running: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = running.then(fn, fn);
  running = run.catch(() => undefined);
  return run;
}

/** Syncs every active Connection in the current Plaid environment. Each failure is reported, not thrown. */
export function syncAll(deps: Deps): Promise<ConnectionSyncResult[]> {
  return exclusive(async () => {
    const list = await deps.db
      .select()
      .from(connections)
      .where(and(isNull(connections.removedAt), eq(connections.plaidEnv, envOf(deps))));
    const results: ConnectionSyncResult[] = [];
    for (const c of list) results.push(await syncOne(deps, c));
    await recategorize(deps.db);
    // Net worth over time. A failed Connection keeps its last known Balances, the best there is.
    await recordSnapshot(deps.db, envOf(deps), deps.now?.() ?? new Date());
    try {
      await flagUnusual(deps);
    } catch (e) {
      console.error("Unusual charges weren't checked:", e instanceof Error ? e.message : e);
    }
    try {
      await reconcile(deps.db, envOf(deps), deps.now?.() ?? new Date());
    } catch (e) {
      console.error("Proposals weren't reconciled:", e instanceof Error ? e.message : e);
    }
    try {
      await checkGoals(deps.db, envOf(deps), deps.now?.() ?? new Date());
    } catch (e) {
      console.error("Goals weren't checked:", e instanceof Error ? e.message : e);
    }
    return results;
  });
}

/** Syncs one Connection. */
export function syncConnection(deps: Deps, connectionId: string): Promise<ConnectionSyncResult> {
  return exclusive(async () => {
    const [c] = await deps.db.select().from(connections).where(eq(connections.id, connectionId));
    if (!c) throw new ConnectionError("That Connection doesn't exist.");
    const result = await syncOne(deps, c);
    await recategorize(deps.db);
    return result;
  });
}

/**
 * Re-applies Categorization rules, so new Transactions and hand edits to the rules file take
 * effect. A broken rules file mustn't stop Syncs: the Transactions page shows the problem.
 */
async function recategorize(db: Db) {
  try {
    await categorizeAll(db);
  } catch (e) {
    console.error("Categorization rules weren't applied:", e instanceof Error ? e.message : e);
  }
}

async function syncOne(
  deps: Deps,
  c: { id: string; institutionName: string; kind: string },
): Promise<ConnectionSyncResult> {
  const base = { connectionId: c.id, institutionName: c.institutionName };
  let result: ConnectionSyncResult;
  try {
    let tx: Awaited<ReturnType<typeof pullTransactions>>;
    try {
      tx = await pullTransactions(deps, c.id);
    } catch (e) {
      if (!(e instanceof ConnectionError && e.code && NO_TRANSACTIONS.has(e.code))) throw e;
      tx = { added: 0, modified: 0, removed: 0, historyStatus: "NO_TRANSACTIONS" };
    }
    const investments = c.kind === "investment" ? await pullInvestments(deps, c.id) : undefined;
    result = { ...base, ok: true, ...tx, investments };
  } catch (e) {
    if (!(e instanceof ConnectionError)) throw e;
    result = { ...base, ok: false, error: e.message, code: e.code };
  }
  // Health and notifications: Re-authentication needed, repeated failures, expiring consent.
  await recordSyncOutcome(deps, c.id, result);
  if (result.ok) await checkConsentExpiry(deps, c.id);
  return result;
}

/**
 * Pulls every page since the saved cursor, then applies them all, plus the new cursor, in one
 * database transaction. A failure part-way changes nothing, and re-running is idempotent.
 */
async function pullTransactions(deps: Deps, connectionId: string) {
  const accessToken = await requireToken(deps, connectionId);
  const [conn] = await deps.db.select().from(connections).where(eq(connections.id, connectionId));
  const startCursor = conn.transactionsCursor ?? undefined;

  let pages: SyncPage[] = [];
  for (let attempt = 0; ; attempt++) {
    try {
      pages = await fetchPages(deps.plaid, accessToken, startCursor);
      break;
    } catch (e) {
      // Plaid's rule: if data changes mid-pagination, restart from the cursor you began with.
      if (e instanceof ConnectionError && e.code === "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION" && attempt < MAX_RESTARTS) {
        continue;
      }
      throw e;
    }
  }

  const now = deps.now?.() ?? new Date();
  const counts = { added: 0, modified: 0, removed: 0 };
  await deps.db.transaction(async (tx) => {
    for (const page of pages) {
      await tx.insert(plaidPayloads).values({ connectionId, endpoint: "/transactions/sync", payload: page });
      await upsertAccounts(tx, connectionId, page.accounts, now);
      for (const t of [...page.added, ...page.modified]) {
        const row = toRow(connectionId, t, now);
        await tx
          .insert(transactions)
          .values(row)
          .onConflictDoUpdate({ target: transactions.id, set: row }); // firstSeenAt keeps its original value
      }
      const removedIds = page.removed.map((r) => r.transaction_id);
      if (removedIds.length > 0) {
        await tx
          .update(transactions)
          .set({ removedAt: now, updatedAt: now })
          .where(and(inArray(transactions.id, removedIds), isNull(transactions.removedAt)));
      }
      counts.added += page.added.length;
      counts.modified += page.modified.length;
      counts.removed += page.removed.length;
    }
    await tx
      .update(connections)
      .set({ transactionsCursor: pages.at(-1)!.next_cursor, lastSyncedAt: now })
      .where(eq(connections.id, connectionId));
  });

  return { ...counts, historyStatus: String(pages.at(-1)!.transactions_update_status) };
}

async function fetchPages(plaid: Plaid, accessToken: string, cursor: string | undefined): Promise<SyncPage[]> {
  const pages: SyncPage[] = [];
  let next = cursor;
  do {
    const page = await plaidCall(() =>
      plaid.transactions.sync({
        access_token: accessToken,
        cursor: next,
        count: PAGE_SIZE,
        options: { include_personal_finance_category: true },
      }),
    );
    pages.push(page);
    next = page.next_cursor;
    if (!page.has_more) break;
  } while (true);
  return pages;
}

function toRow(connectionId: string, t: PlaidTransaction, now: Date) {
  return {
    id: t.transaction_id,
    connectionId,
    accountId: t.account_id,
    amount: String(t.amount),
    isoCurrencyCode: t.iso_currency_code ?? null,
    date: t.date,
    authorizedDate: t.authorized_date ?? null,
    datetime: t.datetime ? new Date(t.datetime) : null,
    name: t.name,
    merchantName: t.merchant_name ?? null,
    pending: t.pending,
    pendingTransactionId: t.pending_transaction_id ?? null,
    plaidCategoryPrimary: t.personal_finance_category?.primary ?? null,
    plaidCategoryDetailed: t.personal_finance_category?.detailed ?? null,
    paymentChannel: t.payment_channel ? String(t.payment_channel) : null,
    updatedAt: now,
    // A Transaction Plaid sends again is current, even if it was removed before.
    removedAt: null,
  };
}

export type TransactionRow = typeof transactions.$inferSelect;

/** The newest Transactions for a Connection, excluding Removed transactions. */
export async function recentTransactions(db: Db, connectionId: string, limit = 5): Promise<TransactionRow[]> {
  return db
    .select()
    .from(transactions)
    .where(and(eq(transactions.connectionId, connectionId), isNull(transactions.removedAt)))
    .orderBy(desc(transactions.date), desc(transactions.id))
    .limit(limit);
}

/** How many visible (not removed) Transactions each Connection has. */
export async function transactionCounts(db: Db): Promise<Map<string, number>> {
  const rows = await db
    .select({ connectionId: transactions.connectionId, n: sql<number>`count(*)::int` })
    .from(transactions)
    .where(isNull(transactions.removedAt))
    .groupBy(transactions.connectionId);
  return new Map(rows.map((r) => [r.connectionId, r.n]));
}
