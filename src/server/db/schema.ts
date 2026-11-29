import { bigint, boolean, date, index, jsonb, numeric, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

/** App-wide key-value settings, such as the PIN hash or Sync cursors. */
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A Connection: Leafly's authorised link to one Institution (Plaid calls it an Item).
 * Removing one sets `removedAt`; rows are never deleted (docs/adr/0006). The access token
 * lives only in the secret store, never here.
 */
export const connections = pgTable("connections", {
  id: uuid("id").primaryKey().defaultRandom(),
  plaidItemId: text("plaid_item_id").notNull().unique(),
  institutionId: text("institution_id").notNull(),
  institutionName: text("institution_name").notNull(),
  /** "bank" or "investment": which Link settings it was created with. */
  kind: text("kind").notNull(),
  /** "sandbox" or "production". Access tokens only work in the environment that issued them. */
  plaidEnv: text("plaid_env").notNull().default("sandbox"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  removedAt: timestamp("removed_at", { withTimezone: true }),
  /** Where the next /transactions/sync resumes. Saved in the same database transaction as the changes it covers. */
  transactionsCursor: text("transactions_cursor"),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
});

/** An Account at an Institution, with its latest Balances. Keyed by Plaid's account_id. */
export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    connectionId: uuid("connection_id").notNull().references(() => connections.id),
    name: text("name").notNull(),
    officialName: text("official_name"),
    /** The last 2–4 characters of the account number, as Plaid provides it. Never the full number. */
    mask: text("mask"),
    type: text("type").notNull(),
    subtype: text("subtype"),
    currentBalance: numeric("current_balance", { precision: 19, scale: 4 }),
    availableBalance: numeric("available_balance", { precision: 19, scale: 4 }),
    isoCurrencyCode: text("iso_currency_code"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("accounts_connection_idx").on(t.connectionId)],
);

/**
 * A Transaction, keyed by Plaid's transaction_id. Append-only: when the Institution withdraws
 * or replaces one (a Pending transaction becoming Posted, say), it becomes a Removed
 * transaction via `removedAt` and is hidden, never deleted (docs/adr/0006).
 */
export const transactions = pgTable(
  "transactions",
  {
    id: text("id").primaryKey(),
    connectionId: uuid("connection_id").notNull().references(() => connections.id),
    accountId: text("account_id").notNull().references(() => accounts.id),
    /** Plaid's sign convention: positive is money leaving the Account, negative is money arriving. */
    amount: numeric("amount", { precision: 19, scale: 4 }).notNull(),
    isoCurrencyCode: text("iso_currency_code"),
    date: date("date").notNull(),
    authorizedDate: date("authorized_date"),
    datetime: timestamp("datetime", { withTimezone: true }),
    name: text("name").notNull(),
    merchantName: text("merchant_name"),
    pending: boolean("pending").notNull(),
    /** On a Posted transaction, the Pending transaction it replaced. */
    pendingTransactionId: text("pending_transaction_id"),
    /** Plaid's personal finance category, the starting point for Categories (docs/plan.md). */
    plaidCategoryPrimary: text("plaid_category_primary"),
    plaidCategoryDetailed: text("plaid_category_detailed"),
    paymentChannel: text("payment_channel"),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
  },
  (t) => [
    index("transactions_account_date_idx").on(t.accountId, t.date),
    index("transactions_connection_idx").on(t.connectionId),
  ],
);

/**
 * Every raw response Plaid returns for a Connection, kept so history can be traced and
 * replayed (docs/adr/0006). Never store a response that contains an access token.
 */
export const plaidPayloads = pgTable(
  "plaid_payloads",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    connectionId: uuid("connection_id").notNull().references(() => connections.id),
    endpoint: text("endpoint").notNull(),
    payload: jsonb("payload").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("plaid_payloads_connection_idx").on(t.connectionId, t.receivedAt)],
);
