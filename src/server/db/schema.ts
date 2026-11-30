import {
  bigint,
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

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
  /** The newest date covered by the last successful investment Transactions fetch. */
  investmentsSyncedThrough: date("investments_synced_through"),
  /** "ok", "login_required" (needs Re-authentication) or "failing" (Syncs keep failing). */
  health: text("health").notNull().default("ok"),
  lastError: text("last_error"),
  lastErrorCode: text("last_error_code"),
  /** Failed Syncs in a row; a success resets it. */
  consecutiveFailures: integer("consecutive_failures").notNull().default(0),
  /** When the Institution's consent runs out (Fidelity: every 12 months), if it has one. */
  consentExpiresAt: timestamp("consent_expires_at", { withTimezone: true }),
});

/** Every notification sent, so the app can show them and never send the same one twice. */
export const notifications = pgTable("notifications", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  /** "reauth", "sync_failing", "consent_expiring", "unusual_charge" or "proposal". */
  kind: text("kind").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  connectionId: uuid("connection_id").references(() => connections.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A Security: a tradable instrument such as a share of a stock or a Fund. Keyed by Plaid's
 * security_id. Workplace plans often hold Securities with no Ticker symbol or price.
 */
export const securities = pgTable("securities", {
  id: text("id").primaryKey(),
  name: text("name"),
  tickerSymbol: text("ticker_symbol"),
  /** Plaid's type: equity, etf, mutual fund, fixed income, cash, derivative, cryptocurrency, loan, other. */
  type: text("type"),
  subtype: text("subtype"),
  isCashEquivalent: boolean("is_cash_equivalent"),
  /** The previous trading day's closing price; null for Securities that aren't publicly traded. */
  closePrice: numeric("close_price", { precision: 19, scale: 6 }),
  closePriceAsOf: date("close_price_as_of"),
  isoCurrencyCode: text("iso_currency_code"),
  sector: text("sector"),
  industry: text("industry"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A Holding: the quantity of one Security in one Account, as of the last Sync. A Holding that
 * disappears from Plaid's response (sold, say) gets `removedAt` instead of being deleted;
 * the raw payloads keep every past snapshot (docs/adr/0006).
 */
export const holdings = pgTable(
  "holdings",
  {
    accountId: text("account_id").notNull().references(() => accounts.id),
    securityId: text("security_id").notNull().references(() => securities.id),
    connectionId: uuid("connection_id").notNull().references(() => connections.id),
    quantity: numeric("quantity", { precision: 24, scale: 8 }),
    institutionPrice: numeric("institution_price", { precision: 19, scale: 6 }),
    institutionPriceAsOf: date("institution_price_as_of"),
    institutionValue: numeric("institution_value", { precision: 19, scale: 4 }),
    costBasis: numeric("cost_basis", { precision: 19, scale: 4 }),
    isoCurrencyCode: text("iso_currency_code"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.securityId] }), index("holdings_connection_idx").on(t.connectionId)],
);

/** A buy, sell, dividend, fee or transfer in an investment Account. Keyed by Plaid's id. */
export const investmentTransactions = pgTable(
  "investment_transactions",
  {
    id: text("id").primaryKey(),
    connectionId: uuid("connection_id").notNull().references(() => connections.id),
    accountId: text("account_id").notNull().references(() => accounts.id),
    securityId: text("security_id").references(() => securities.id),
    date: date("date").notNull(),
    name: text("name"),
    quantity: numeric("quantity", { precision: 24, scale: 8 }),
    /** Plaid's sign: positive is cash leaving the Account (a buy), negative is cash arriving (a sale or dividend). */
    amount: numeric("amount", { precision: 19, scale: 4 }),
    price: numeric("price", { precision: 19, scale: 6 }),
    fees: numeric("fees", { precision: 19, scale: 4 }),
    type: text("type"),
    subtype: text("subtype"),
    /** Set on a Transaction that cancels another one. */
    cancelTransactionId: text("cancel_transaction_id"),
    isoCurrencyCode: text("iso_currency_code"),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("investment_transactions_account_date_idx").on(t.accountId, t.date)],
);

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
    /**
     * The Category shown: `categoryOverride`, else the newest matching Categorization rule,
     * else Plaid's primary category. Derived; recomputed after each Sync and rule change.
     */
    category: text("category"),
    /** The owner's re-categorisation of just this Transaction. */
    categoryOverride: text("category_override"),
    paymentChannel: text("payment_channel"),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
  },
  (t) => [
    index("transactions_account_date_idx").on(t.accountId, t.date),
    index("transactions_connection_idx").on(t.connectionId),
    // The Transactions list sorts every Account's history by date.
    index("transactions_date_idx").on(t.date, t.id),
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

/**
 * Net worth and its parts, recorded after every Sync of all Connections. Append-only
 * (docs/adr/0006): a new row each time, never updated; a day's snapshot is its latest row.
 */
export const netWorthSnapshots = pgTable(
  "net_worth_snapshots",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    plaidEnv: text("plaid_env").notNull(),
    /** The owner's local date when it was taken. */
    date: date("date").notNull(),
    cash: numeric("cash", { precision: 19, scale: 4 }).notNull(),
    investments: numeric("investments", { precision: 19, scale: 4 }).notNull(),
    otherAssets: numeric("other_assets", { precision: 19, scale: 4 }).notNull(),
    creditCards: numeric("credit_cards", { precision: 19, scale: 4 }).notNull(),
    loans: numeric("loans", { precision: 19, scale: 4 }).notNull(),
    netWorth: numeric("net_worth", { precision: 19, scale: 4 }).notNull(),
    takenAt: timestamp("taken_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("net_worth_snapshots_env_date_idx").on(t.plaidEnv, t.date, t.takenAt)],
);

/**
 * The owner's decision on a detected Recurring charge, by merchant. Detection itself is
 * recomputed from Transactions each time, so only the decision is stored.
 */
export const recurringDecisions = pgTable(
  "recurring_decisions",
  {
    plaidEnv: text("plaid_env").notNull(),
    /** The normalized merchant, as recurring.ts's merchantKey() makes it. */
    merchantKey: text("merchant_key").notNull(),
    /** "confirmed" or "dismissed". */
    status: text("status").notNull(),
    decidedAt: timestamp("decided_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.plaidEnv, t.merchantKey] })],
);

/** A Transaction flagged as an Unusual charge. Flagged once, so the owner is notified once. */
export const unusualCharges = pgTable("unusual_charges", {
  transactionId: text("transaction_id").primaryKey().references(() => transactions.id),
  plaidEnv: text("plaid_env").notNull(),
  /** The merchant had never been charged before. */
  unfamiliar: boolean("unfamiliar").notNull(),
  /** Above the owner's threshold when flagged. */
  overThreshold: boolean("over_threshold").notNull(),
  flaggedAt: timestamp("flagged_at", { withTimezone: true }).notNull().defaultNow(),
  /** When the owner marked it as expected. */
  expectedAt: timestamp("expected_at", { withTimezone: true }),
});

/** Merchants the owner expects, with the largest amount that's still not unusual for them. */
export const expectedMerchants = pgTable(
  "expected_merchants",
  {
    plaidEnv: text("plaid_env").notNull(),
    /** As recurring.ts's merchantKey() makes it. */
    merchantKey: text("merchant_key").notNull(),
    upTo: numeric("up_to", { precision: 19, scale: 4 }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.plaidEnv, t.merchantKey] })],
);

/**
 * A Lesson Claude wrote for one glossary term, with the owner's numbers at the time. Writing
 * it again adds a row; the newest is shown.
 */
export const lessons = pgTable(
  "lessons",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    plaidEnv: text("plaid_env").notNull(),
    /** The GLOSSARY.md term, spelled as there. */
    term: text("term").notNull(),
    /** The Lesson's parts, as lessons.ts's LessonSchema describes them. */
    content: jsonb("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("lessons_env_term_idx").on(t.plaidEnv, t.term, t.createdAt)],
);

/** Glossary terms whose Concept card the owner has seen; each card shows only once. */
export const conceptCardsSeen = pgTable("concept_cards_seen", {
  /** The GLOSSARY.md term, spelled as there. */
  term: text("term").primaryKey(),
  seenAt: timestamp("seen_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A finished Knowledge check: how many of a Lesson's questions the owner got right first time. */
export const knowledgeChecks = pgTable("knowledge_checks", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  lessonId: bigint("lesson_id", { mode: "number" }).notNull().references(() => lessons.id),
  /** The Lesson's GLOSSARY.md term, kept here so Levels need no join. */
  term: text("term").notNull(),
  correct: integer("correct").notNull(),
  total: integer("total").notNull(),
  takenAt: timestamp("taken_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A Categorization rule Claude suggested from Transaction history. The owner accepts it (it's
 * then saved like any other rule) or rejects it (so it isn't suggested again).
 */
export const ruleSuggestions = pgTable("rule_suggestions", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  plaidEnv: text("plaid_env").notNull(),
  contains: text("contains").notNull(),
  category: text("category").notNull(),
  /** Claude's one-sentence reason, for the owner. */
  reason: text("reason").notNull(),
  /** "pending", "accepted" or "rejected". */
  status: text("status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
});

/**
 * A Fund's Look-through allocation and Expense ratio (docs/adr/0008): suggested by Claude from
 * public sources, or entered by the owner, and counted only once the owner confirms it.
 */
export const fundFacts = pgTable("fund_facts", {
  securityId: text("security_id").primaryKey().references(() => securities.id),
  /** Fractions per Asset class that add up to 1, as portfolio.ts's Allocation. Null when not found. */
  allocation: jsonb("allocation"),
  /** The yearly fee as a percentage, such as 0.03 for 0.03%. */
  expenseRatio: numeric("expense_ratio", { precision: 8, scale: 4 }),
  /** Tracks a broad market index, which the IPS may exempt from its single-Security limit. */
  broadIndex: boolean("broad_index"),
  /** Where Claude found the figures. */
  sources: jsonb("sources").notNull().default([]),
  /** The date the source gives for its figures, as it gives it. */
  asOf: text("as_of"),
  /** Claude's note, such as what it couldn't find. */
  note: text("note"),
  /** "claude" or "owner": who supplied the current figures. */
  source: text("source").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  /** Set when the owner confirms; only confirmed allocations split a Fund. */
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
});

/**
 * A Proposal: trades Claude drafted, checked and priced by app code (docs/adr/0002). Claude
 * only proposes; whether it's Actionable is decided in code and stored with the checks.
 */
export const proposals = pgTable("proposals", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  plaidEnv: text("plaid_env").notNull(),
  /** "portfolio" for Rebalance whole portfolio, else the Asset class it was generated for. */
  scope: text("scope").notNull(),
  /** "actionable" or "educational". */
  kind: text("kind").notNull(),
  /** "proposed", "approved", "filled", "rejected" or "unmatched"; expiry is worked out from expiresAt. */
  status: text("status").notNull().default("proposed"),
  /** Claude's reasoning, as Markdown. */
  summary: text("summary").notNull(),
  /** The IPS passages Claude cites, quoted. */
  ipsCitations: jsonb("ips_citations").notNull(),
  /** The code checks: [{ ok, message }]. */
  checks: jsonb("checks").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
});

/** One trade in a Proposal, priced from a fresh quote recorded with it. */
export const proposalTrades = pgTable("proposal_trades", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  proposalId: bigint("proposal_id", { mode: "number" }).notNull().references(() => proposals.id),
  accountId: text("account_id").notNull().references(() => accounts.id),
  /** Set when Leafly knows the Security (it's held somewhere). */
  securityId: text("security_id").references(() => securities.id),
  tickerSymbol: text("ticker_symbol").notNull(),
  name: text("name"),
  /** "stock", "etf", "mutual fund", "bond", "option", "crypto" or "other". */
  securityType: text("security_type").notNull(),
  /** "buy" or "sell". */
  action: text("action").notNull(),
  quantity: numeric("quantity", { precision: 24, scale: 8 }).notNull(),
  /** "limit" for stocks and ETFs; "end-of-day" for mutual funds. */
  orderType: text("order_type").notNull(),
  limitPrice: numeric("limit_price", { precision: 19, scale: 4 }),
  quotePrice: numeric("quote_price", { precision: 19, scale: 6 }),
  /** "finnhub" or "close", as quotes/index.ts's Quote. */
  quoteSource: text("quote_source"),
  quoteTakenAt: timestamp("quote_taken_at", { withTimezone: true }),
  quoteAsOf: date("quote_as_of"),
  estimatedValue: numeric("estimated_value", { precision: 19, scale: 4 }),
  /** Claude's one-line reason for this trade. */
  reason: text("reason").notNull(),
  /** The Fill that Reconciliation matched to this trade's Order ticket. */
  fillTransactionId: text("fill_transaction_id").references(() => investmentTransactions.id),
  /** Why this trade can't be approved, if it can't. */
  problem: text("problem"),
});

/**
 * Every version of the IPS saved through a Policy revision, newest last. The file in data/
 * is the current one; this keeps the history (docs/plan.md, IPS and Strategies).
 */
export const policyRevisions = pgTable("policy_revisions", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  text: text("text").notNull(),
  /** What changed, in the owner's words; "Before Leafly kept history" for the first one. */
  note: text("note").notNull(),
  savedAt: timestamp("saved_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A Suggested Policy revision (GLOSSARY.md) Claude drafted with the owner in the AI panel
 * (docs/adr/0013). It changes the IPS only when the owner saves it with the PIN.
 */
export const policySuggestions = pgTable("policy_suggestions", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  /** "initial" for the owner's first IPS, or "revision". */
  kind: text("kind").notNull(),
  text: text("text").notNull(),
  /** Claude's note for the owner: what it changes and why. */
  note: text("note").notNull(),
  /** The IPS it was drafted against; null for an initial one. Saving is refused if the IPS has changed since. */
  baseText: text("base_text"),
  /** "pending", "accepted", "rejected", or "superseded" by a newer suggestion. */
  status: text("status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
});

/** The owner's monthly Budget for one Category: the same limit every month. */
export const budgets = pgTable(
  "budgets",
  {
    plaidEnv: text("plaid_env").notNull(),
    /** A Category name, spelled as the Transactions show it. */
    category: text("category").notNull(),
    monthly: numeric("monthly", { precision: 19, scale: 2 }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.plaidEnv, t.category] })],
);

/**
 * A Goal (GLOSSARY.md): one measure from goals.ts's MEASURES, a target and an optional Target
 * date. Claude can only add one as "suggested" (docs/adr/0011); the owner's Accept starts it.
 * Never deleted: a rejected or stopped Goal keeps its row and its status.
 */
export const goals = pgTable("goals", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  plaidEnv: text("plaid_env").notNull(),
  name: text("name").notNull(),
  /** A key of goals.ts's MEASURES, such as "balance" or "savings_rate". */
  measure: text("measure").notNull(),
  /** Account ids, for the measures that use chosen Accounts. */
  accountIds: jsonb("account_ids").$type<string[]>().notNull().default([]),
  /** The Category, for "category_spending". */
  category: text("category"),
  /** How many full months an averaged measure covers. */
  months: integer("months"),
  target: numeric("target", { precision: 19, scale: 4 }).notNull(),
  targetDate: date("target_date"),
  /** Why this Goal, as plain text: Claude's reasoning from the owner's numbers, or the owner's note. */
  reason: text("reason").notNull().default(""),
  /** "claude" or "owner". */
  source: text("source").notNull(),
  /** "suggested", "active", "rejected" or "stopped". A reached Goal is active with achievedAt set. */
  status: text("status").notNull(),
  /** The measure's value when the owner started the Goal; progress runs from here. */
  startValue: numeric("start_value", { precision: 19, scale: 4 }),
  startedAt: timestamp("started_at", { withTimezone: true }),
  achievedAt: timestamp("achieved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
});

/** An active Goal's value, recorded after each Sync. Append-only, like netWorthSnapshots. */
export const goalProgress = pgTable(
  "goal_progress",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    goalId: bigint("goal_id", { mode: "number" }).notNull().references(() => goals.id),
    /** The owner's local date. */
    date: date("date").notNull(),
    value: numeric("value", { precision: 19, scale: 4 }).notNull(),
    takenAt: timestamp("taken_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("goal_progress_goal_date_idx").on(t.goalId, t.date, t.takenAt)],
);
