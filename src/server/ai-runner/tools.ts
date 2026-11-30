import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { summarizeBalances } from "../balances";
import { listBudgets } from "../budgets";
import type { Db } from "../db";
import { accounts, connections, holdings, securities } from "../db/schema";
import { concentration, fundCosts } from "../costs";
import { confirmedAllocations, listFunds } from "../fund-facts";
import { formatMeasure, GoalError, listGoals, MEASURE_KEYS, MEASURES, suggestGoal } from "../goals";
import { drift, ipsFile, IpsError, loadIps } from "../ips";
import { dailyNetWorth, localDate } from "../net-worth";
import { loadPortfolio } from "../portfolio";
import { listRecurring } from "../recurring";
import { monthlySpending } from "../spending";
import { listTransactions, parseFilters } from "../transactions";

/**
 * Leafly's tools for Claude, served over MCP by /api/mcp (docs/adr/0009). Every tool only
 * reads (docs/adr/0002), except suggest_goal, which only writes a Suggested goal for the owner
 * to accept (docs/adr/0011). Masking (docs/adr/0005): account masks, official names and any
 * personal identity data never leave; amounts, merchant names and Account names may.
 */

/** Long digit runs in a bank's description can be account or reference numbers. */
export const maskDigits = (s: string) => s.replace(/\d{4,}/g, "••••");

const num = (v: string | null) => (v === null ? null : Number(v));
const json = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data) }] });
const readOnly = { readOnlyHint: true, openWorldHint: false } as const;
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");

export function createToolServer(db: Db, env: string, now = new Date(), ipsPath = ipsFile()): McpServer {
  const server = new McpServer({ name: "leafly", version: "1.0.0" });

  server.registerTool(
    "get_balances",
    {
      description:
        "Every Account with its Current balance and Available balance, plus totals: cash, investments, credit cards, loans, total assets, total liabilities and Net worth. Liabilities are positive amounts owed.",
      annotations: readOnly,
    },
    async () => {
      const list = await db
        .select({
          id: accounts.id,
          institution: connections.institutionName,
          name: accounts.name,
          type: accounts.type,
          subtype: accounts.subtype,
          currentBalance: accounts.currentBalance,
          availableBalance: accounts.availableBalance,
          currency: accounts.isoCurrencyCode,
        })
        .from(accounts)
        .innerJoin(connections, eq(connections.id, accounts.connectionId))
        .where(and(eq(connections.plaidEnv, env), isNull(connections.removedAt)));
      return json({
        totals: summarizeBalances(list),
        accounts: list.map((a) => ({ ...a, currentBalance: num(a.currentBalance), availableBalance: num(a.availableBalance) })),
      });
    },
  );

  server.registerTool(
    "get_net_worth_history",
    {
      description: "Net worth and its parts by Account type, one point per day, oldest first. Liabilities are positive amounts owed.",
      inputSchema: { days: z.number().int().min(1).max(3650).default(90).describe("How many days back to go") },
      annotations: readOnly,
    },
    async ({ days }) => {
      const from = localDate(new Date(now.getTime() - days * 86_400_000));
      return json((await dailyNetWorth(db, env)).filter((p) => p.date >= from));
    },
  );

  server.registerTool(
    "get_spending",
    {
      description:
        "Spending, income and Cash flow per month from bank and credit card Accounts, with spending per Category. Transfers between the owner's own Accounts are left out. Oldest month first. Also the owner's monthly Budget per Category, to compare with spending.",
      inputSchema: { months: z.number().int().min(1).max(24).default(6).describe("How many recent months") },
      annotations: readOnly,
    },
    async ({ months }) => json({ months: (await monthlySpending(db, env)).slice(-months), monthlyBudgets: await listBudgets(db, env) }),
  );

  server.registerTool(
    "get_recurring_charges",
    {
      description:
        "Recurring charges detected from Transaction history: merchant, Category, frequency, last amount and date, yearly cost, and whether one looks overdue (perhaps cancelled). `decision` is the owner's: confirmed, or null if not reviewed. Largest yearly cost first.",
      annotations: readOnly,
    },
    async () => {
      const list = await listRecurring(db, env, localDate(now));
      return json(list.filter((r) => r.decision !== "dismissed"));
    },
  );

  server.registerTool(
    "get_holdings",
    {
      description:
        "Every current Holding in investment Accounts: the Security (Ticker symbol, name, type), quantity, price, value and Cost basis, largest value first, plus the total value.",
      annotations: readOnly,
    },
    async () => {
      const rows = await db
        .select({
          institution: connections.institutionName,
          account: accounts.name,
          ticker: securities.tickerSymbol,
          security: securities.name,
          type: securities.type,
          quantity: holdings.quantity,
          price: sql<string | null>`coalesce(${holdings.institutionPrice}, ${securities.closePrice})`,
          value: holdings.institutionValue,
          costBasis: holdings.costBasis,
          currency: holdings.isoCurrencyCode,
        })
        .from(holdings)
        .innerJoin(securities, eq(securities.id, holdings.securityId))
        .innerJoin(accounts, eq(accounts.id, holdings.accountId))
        .innerJoin(connections, eq(connections.id, holdings.connectionId))
        .where(and(eq(connections.plaidEnv, env), isNull(connections.removedAt), isNull(holdings.removedAt)))
        .orderBy(sql`${holdings.institutionValue} desc nulls last`);
      const list = rows.map((h) => ({ ...h, quantity: num(h.quantity), price: num(h.price), value: num(h.value), costBasis: num(h.costBasis) }));
      return json({ totalValue: list.reduce((t, h) => t + (h.value ?? 0), 0), holdings: list });
    },
  );

  server.registerTool(
    "list_transactions",
    {
      description:
        "Individual Transactions, newest first, 100 per page. Use the summary tools first; call this only when individual Transactions are needed. Amount sign: positive is money leaving the Account, negative is money arriving.",
      inputSchema: {
        category: z.string().optional().describe('A Category name, such as "Food and drink"'),
        from: DATE.optional().describe("Earliest date, inclusive"),
        to: DATE.optional().describe("Latest date, inclusive"),
        search: z.string().optional().describe("Matched against the merchant name and description"),
        accountId: z.string().optional().describe("An Account id from get_balances"),
        page: z.number().int().min(1).default(1),
      },
      annotations: readOnly,
    },
    async (a) => {
      const f = parseFilters({ category: a.category, from: a.from, to: a.to, q: a.search, account: a.accountId, page: String(a.page) });
      const { rows, hasMore } = await listTransactions(db, env, f);
      return json({
        hasMore,
        transactions: rows.map((t) => ({
          date: t.date,
          merchant: t.merchantName,
          description: maskDigits(t.name),
          amount: Number(t.amount),
          currency: t.isoCurrencyCode,
          pending: t.pending,
          category: t.category,
          account: t.accountName,
          institution: t.institutionName,
        })),
      });
    },
  );

  server.registerTool(
    "get_asset_allocation",
    {
      description:
        "The Asset allocation (value and share per Asset class, each Fund split by its confirmed Look-through allocation) against the IPS's Target allocation, with Drift per Asset class in percentage points and whether it's past the allowed drift. Funds not yet split are left out of the shares and reported separately.",
      annotations: readOnly,
    },
    async () => {
      const p = await loadPortfolio(db, env, await confirmedAllocations(db));
      const round = (n: number) => Math.round(n * 10000) / 100;
      let ips;
      try {
        ips = await loadIps(ipsPath);
      } catch (e) {
        if (!(e instanceof IpsError)) throw e;
        return json({ ipsProblem: e.message });
      }
      const rows = drift(p, ips?.targets ?? []);
      return json({
        portfolioValue: p.total,
        fundsNotYetSplit: { value: p.unsplitValue, funds: p.unsplit.map((f) => f.name) },
        ips: ips ? "loaded" : "The owner has no IPS yet, so there's no Target allocation.",
        assetClasses: rows.map((r) => ({
          assetClass: r.assetClass,
          value: r.value,
          percent: round(r.current),
          ...(ips && {
            targetPercent: round(r.target),
            driftPoints: round(r.drift),
            allowedDriftPoints: r.allowedDrift === null ? null : round(r.allowedDrift),
            pastAllowedDrift: r.outside,
          }),
        })),
      });
    },
  );

  server.registerTool(
    "get_costs_and_concentration",
    {
      description:
        "Each Fund's confirmed Expense ratio (percent) and yearly cost in dollars, the Portfolio's weighted Expense ratio, and Concentration risk: the largest Securities and sectors by share of the Portfolio, and anything above the IPS's limits (broad index Funds are exempt from the single-Security limit).",
      annotations: readOnly,
    },
    async () => {
      const p = await loadPortfolio(db, env, await confirmedAllocations(db));
      const funds = await listFunds(db, env);
      let ips;
      try {
        ips = await loadIps(ipsPath);
      } catch (e) {
        if (!(e instanceof IpsError)) throw e;
      }
      const limits = ips?.limits ?? null;
      const c = fundCosts(funds, p.total, limits);
      const broad = new Set(funds.filter((f) => f.facts?.confirmedAt && f.facts.broadIndex).map((f) => f.securityId));
      const k = concentration(p, ips ? drift(p, ips.targets) : [], limits, broad);
      const pc = (n: number) => Math.round(n * 10000) / 100;
      return json({
        limitsPercent: limits && {
          highestExpenseRatio: limits.maxExpenseRatio === null ? null : pc(limits.maxExpenseRatio),
          largestSingleSecurity: limits.maxSecurity === null ? null : pc(limits.maxSecurity),
          largestSector: limits.maxSector === null ? null : pc(limits.maxSector),
        },
        expenseRatios: {
          yearlyCost: Math.round(c.yearlyCost * 100) / 100,
          weightedPercent: Math.round(c.weighted * 1e6) / 1e4,
          fundsWithoutConfirmedExpenseRatio: c.unknown,
          funds: c.funds.map((f) => ({ ticker: f.ticker, name: f.name, value: f.value, expenseRatioPercent: f.expenseRatio === null ? null : pc(f.expenseRatio), yearlyCost: f.yearlyCost, aboveLimit: f.overLimit })),
        },
        concentration: {
          largestSecurities: k.securities.slice(0, 10).map((s) => ({ ticker: s.ticker, name: s.name, percent: pc(s.share), exemptFromLimitAs: s.exempt, aboveLimit: s.overLimit })),
          sectors: k.sectors.map((s) => ({ sector: s.sector, percent: pc(s.share), aboveLimit: s.overLimit })),
          assetClassesAboveCeiling: k.assetClasses.map((a) => ({ assetClass: a.assetClass, percent: pc(a.share), ceilingPercent: pc(a.ceiling) })),
        },
      });
    },
  );

  server.registerTool(
    "get_goals",
    {
      description:
        "The owner's Goals: tracked ones (with the value now, the value when each started, progress as a percentage, whether it's reached, whether it's on track for its Target date, and the change still needed each month) and Suggested goals not yet decided.",
      annotations: readOnly,
    },
    async () =>
      json(
        (await listGoals(db, env, now)).map((g) => ({
          id: g.id,
          status: g.status === "suggested" ? "suggested, waiting for the owner" : g.progress.reached ? "reached" : "tracking",
          name: g.name,
          measure: g.measure,
          measures: g.description,
          target: formatMeasure(g.measure, g.target),
          targetDate: g.targetDate,
          now: formatMeasure(g.measure, g.progress.value),
          ...(g.status === "active" && {
            atStart: formatMeasure(g.measure, g.startValue),
            startedOn: g.startedAt && localDate(g.startedAt),
            progressPercent: g.progress.fraction === null ? null : Math.round(g.progress.fraction * 100),
            onTrack: g.progress.onTrack,
            pastTargetDate: g.progress.pastTargetDate,
            neededEachMonth: g.progress.perMonth,
          }),
          reason: g.reason,
        })),
      ),
  );

  server.registerTool(
    "suggest_goal",
    {
      description: [
        "Submits one Goal the owner has agreed to in this conversation, as a Suggested goal. It's tracked only once the owner accepts it in the app, so say it's waiting for their Accept; never say it's been set.",
        "Base the target and Target date on the owner's own numbers from the other tools, not on generic rules of thumb.",
        "Measures:",
        ...MEASURE_KEYS.map((k) => `- ${k}: ${MEASURES[k].help}${"months" in MEASURES[k] ? `, averaged over \`months\` full months (default ${MEASURES[k].months})` : ""}.`),
        "Units of `target`: US dollars, except emergency_fund in months of spending and savings_rate in percent (20 means 20%).",
      ].join("\n"),
      inputSchema: {
        name: z.string().max(80).describe('Short, in the owner\'s words, such as "Pay off the Card"'),
        measure: z.enum(MEASURE_KEYS),
        accountIds: z.array(z.string()).optional().describe("Account ids from get_balances, for balance, debt and emergency_fund"),
        category: z.string().optional().describe("For category_spending: a Category get_spending shows"),
        months: z.number().int().min(1).max(12).optional().describe("Full months to average over, for the averaged measures"),
        target: z.number(),
        targetDate: DATE.optional().describe("When it should be reached, after today"),
        reason: z.string().max(2000).describe("Why this Goal and this target, citing the owner's own figures. Plain text, shown to the owner."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (a) => {
      try {
        const { id, currentValue } = await suggestGoal(db, env, a, now);
        return json({ suggestedGoalId: id, currentValue, status: "Waiting for the owner to accept or reject it in the app." });
      } catch (e) {
        if (!(e instanceof GoalError)) throw e;
        return { isError: true, content: [{ type: "text" as const, text: e.message }] };
      }
    },
  );

  return server;
}
