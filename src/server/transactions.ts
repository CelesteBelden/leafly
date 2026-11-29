import { and, asc, desc, eq, gte, ilike, isNotNull, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "./db";
import { accounts, connections, transactions } from "./db/schema";

/** The Transactions list's filters, as parsed from the page's search params. */
export type TransactionFilters = {
  accountId?: string;
  /** Plaid's primary personal finance category, such as FOOD_AND_DRINK. */
  category?: string;
  /** Inclusive dates, YYYY-MM-DD. */
  from?: string;
  to?: string;
  /** Matched against the merchant name and the description. */
  q?: string;
  showRemoved: boolean;
  page: number;
};

export const PAGE_SIZE = 100;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
type Params = Record<string, string | string[] | undefined>;

/** Reads filters from untrusted search params, dropping anything malformed. */
export function parseFilters(p: Params): TransactionFilters {
  const one = (k: string) => {
    const v = p[k];
    const s = (Array.isArray(v) ? v[0] : v)?.trim();
    return s ? s.slice(0, 200) : undefined;
  };
  const date = (k: string) => {
    const v = one(k);
    // The round trip rejects dates like 2026-02-30, which Postgres would refuse.
    return v && DATE.test(v) && new Date(Date.parse(v) || 0).toISOString().startsWith(v) ? v : undefined;
  };
  const page = Number(one("page"));
  return {
    accountId: one("account"),
    category: one("category"),
    from: date("from"),
    to: date("to"),
    q: one("q"),
    showRemoved: one("removed") === "1",
    page: Number.isInteger(page) && page >= 1 ? Math.min(page, 10_000) : 1,
  };
}

/** Escapes LIKE wildcards so a search for "50%" matches the text "50%". */
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export type TransactionListRow = Awaited<ReturnType<typeof listTransactions>>["rows"][number];

/**
 * Transactions newest first in one Plaid environment, filtered and paged. Removed
 * transactions are hidden unless asked for (docs/adr/0006). Transactions from removed
 * Connections stay listed: they're still history.
 */
export async function listTransactions(db: Db, env: string, f: TransactionFilters) {
  const where: (SQL | undefined)[] = [eq(connections.plaidEnv, env)];
  if (!f.showRemoved) where.push(isNull(transactions.removedAt));
  if (f.accountId) where.push(eq(transactions.accountId, f.accountId));
  if (f.category) where.push(eq(transactions.plaidCategoryPrimary, f.category));
  if (f.from) where.push(gte(transactions.date, f.from));
  if (f.to) where.push(lte(transactions.date, f.to));
  if (f.q) {
    const pattern = `%${likeEscape(f.q)}%`;
    where.push(or(ilike(transactions.merchantName, pattern), ilike(transactions.name, pattern)));
  }
  const rows = await db
    .select({
      id: transactions.id,
      date: transactions.date,
      name: transactions.name,
      merchantName: transactions.merchantName,
      amount: transactions.amount,
      isoCurrencyCode: transactions.isoCurrencyCode,
      pending: transactions.pending,
      category: transactions.plaidCategoryPrimary,
      removedAt: transactions.removedAt,
      accountName: accounts.name,
      accountMask: accounts.mask,
      institutionName: connections.institutionName,
    })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .innerJoin(connections, eq(connections.id, transactions.connectionId))
    .where(and(...where))
    .orderBy(desc(transactions.date), sql`${transactions.datetime} desc nulls last`, desc(transactions.id))
    // One extra row tells whether an older page exists.
    .limit(PAGE_SIZE + 1)
    .offset((f.page - 1) * PAGE_SIZE);
  return { rows: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE };
}

/** The Accounts and Categories the filters can pick from, in one Plaid environment. */
export async function transactionFilterOptions(db: Db, env: string) {
  const [accountList, categoryRows] = await Promise.all([
    db
      .select({ id: accounts.id, name: accounts.name, mask: accounts.mask, institutionName: connections.institutionName })
      .from(accounts)
      .innerJoin(connections, eq(connections.id, accounts.connectionId))
      .where(eq(connections.plaidEnv, env))
      .orderBy(asc(connections.institutionName), asc(accounts.name)),
    db
      .selectDistinct({ category: transactions.plaidCategoryPrimary })
      .from(transactions)
      .innerJoin(connections, eq(connections.id, transactions.connectionId))
      .where(and(eq(connections.plaidEnv, env), isNotNull(transactions.plaidCategoryPrimary)))
      .orderBy(asc(transactions.plaidCategoryPrimary)),
  ]);
  return { accounts: accountList, categories: categoryRows.map((r) => r.category as string) };
}

/** Plaid's FOOD_AND_DRINK as "Food and drink". */
export function categoryLabel(c: string | null): string {
  if (!c) return "Uncategorized";
  const s = c.toLowerCase().replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
