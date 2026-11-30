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
import type { AiRunner } from ".";
import { ASSET_CLASSES } from "../asset-classes";
import { CategoryError, rulesFile } from "../categories";
import { lookUpFunds } from "../fund-facts";
import { allTerms, termSlug } from "../glossary";
import { writeLesson } from "../lessons";
import type { Notifier } from "../notifier";
import { buildInitialIps, listRevisions, pendingPolicySuggestion, readIpsText, suggestPolicy } from "../policy";
import { generateProposal, getProposal, ProposalError } from "../proposals";
import { QuoteError, type QuoteProvider } from "../quotes";
import { ruleOverview, suggestRule } from "../rule-suggestions";

/**
 * Leafly's tools for Claude, served over MCP by /api/mcp (docs/adr/0009). Every tool only
 * reads (docs/adr/0002), except the WRITE_TOOLS, registered only for the AI panel's chat
 * (docs/adr/0011, docs/adr/0012): each writes a suggestion the owner decides on, or starts a
 * separate run whose result the owner reviews. Masking (docs/adr/0005): account masks,
 * official names and any personal identity data never leave; amounts, merchant names and
 * Account names may.
 */

/** What the writing tools need, given only for a chat run. */
export type ChatTools = { runner: AiRunner; quotes: QuoteProvider; notifier: Notifier };

/** Long digit runs in a bank's description can be account or reference numbers. */
export const maskDigits = (s: string) => s.replace(/\d{4,}/g, "••••");

const num = (v: string | null) => (v === null ? null : Number(v));
const json = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data) }] });
const readOnly = { readOnlyHint: true, openWorldHint: false } as const;
const writes = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");

/** A problem Claude can fix or tell the owner about, returned as a tool error. */
const SHOWN = [GoalError, CategoryError, ProposalError, QuoteError, IpsError];
const failed = (e: unknown) => {
  if (!SHOWN.some((E) => e instanceof E)) throw e;
  return { isError: true, content: [{ type: "text" as const, text: (e as Error).message }] };
};

export function createToolServer(db: Db, env: string, now = new Date(), ipsPath = ipsFile(), chat?: ChatTools, rulesPath = rulesFile()): McpServer {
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
    "get_categorization_rules",
    {
      description:
        "The owner's saved Categorization rules (the newest matching rule wins), Suggested rules waiting for the owner and ones they rejected, the Category names in use, and a summary of their merchants: how many Transactions each has, in which Categories, and Plaid's detailed category.",
      annotations: readOnly,
    },
    async () => json(await ruleOverview(db, env, rulesPath)),
  );

  server.registerTool(
    "get_ips",
    {
      description:
        "The owner's Investment Policy Statement (IPS) as Markdown, or null if they have none yet; the Suggested Policy revision waiting for them, if any; and the history of saved versions, with each one's note.",
      annotations: readOnly,
    },
    async () => {
      const [text, pending, history] = await Promise.all([readIpsText(ipsPath), pendingPolicySuggestion(db, ipsPath), listRevisions(db)]);
      return json({
        ips: text,
        waitingForOwner: pending && { kind: pending.kind, note: pending.note, draftedOn: localDate(pending.createdAt), outOfDate: pending.stale },
        history: history.map((r) => ({ savedOn: localDate(r.savedAt), note: r.note })),
      });
    },
  );

  if (!chat) return server;

  const percent = (what: string, max: number) => z.number().min(0).max(max).describe(`${what}, in percent (20 means 20%)`);
  server.registerTool(
    "draft_initial_ips",
    {
      description: [
        "IPS onboarding: submits the owner's first Investment Policy Statement, once you've worked through each part with them (see IPS onboarding in your instructions). Only while they have no IPS.",
        "Leafly builds the Markdown from these answers. It becomes a Suggested Policy revision: the owner reviews it on the Policy page (/investments/policy) and saves it with their PIN, so say it's waiting for them; never say it's set.",
        `Asset classes: ${ASSET_CLASSES.join(", ")}. Targets must add up to 100.`,
      ].join("\n"),
      inputSchema: {
        goals: z.array(z.string().max(300)).max(10).describe("What the money is for, in the owner's words, one per line; per Account where they differ"),
        timeHorizon: z.string().max(300).describe("When the money will be needed"),
        riskTolerance: z.string().max(300).describe("How much of a drop the owner can sit through, and why"),
        targets: z
          .array(z.object({ assetClass: z.enum(ASSET_CLASSES), targetPercent: percent("Share of the Portfolio", 100), allowedDriftPercent: percent("How far it may drift either way before rebalancing", 50) }))
          .min(1)
          .max(ASSET_CLASSES.length),
        limits: z
          .object({
            highestExpenseRatioPercent: percent("Highest Expense ratio for a Fund", 5).optional(),
            largestSingleSecurityPercent: percent("Largest share of the Portfolio in one Security", 100).optional(),
            largestSectorPercent: percent("Largest share in one sector", 100).optional(),
          })
          .optional(),
        rules: z.array(z.string().max(300)).max(20).describe("Plain rules the owner chose, such as when to rebalance"),
        exclusions: z.array(z.string().max(300)).max(20).describe("What must never be in an Actionable proposal; empty if they haven't decided"),
        note: z.string().max(2000).describe("For the owner: a short summary of what they chose and why, citing their own figures"),
      },
      annotations: writes,
    },
    async ({ note, ...answers }) => {
      try {
        const id = await suggestPolicy(db, { kind: "initial", text: buildInitialIps(answers, now), note }, ipsPath);
        return json({ suggestionId: id, link: "/investments/policy", status: "Waiting for the owner to review it and save it with their PIN." });
      } catch (e) {
        return failed(e);
      }
    },
  );

  server.registerTool(
    "suggest_policy_revision",
    {
      description:
        "Submits a revision of the owner's existing IPS (read it with get_ips first) as a Suggested Policy revision, replacing any earlier one still waiting. Send the whole new IPS, keeping its layout: the \"## Target allocation\" table (Asset class | Target | Allowed drift, adding up to 100%) and the optional \"## Limits\" table. Only change what the owner agreed to. They see a before-and-after comparison on the Policy page (/investments/policy) and save it with their PIN.",
      inputSchema: {
        text: z.string().max(50_000).describe("The whole revised IPS, in Markdown"),
        note: z.string().max(2000).describe("For the owner: what changes and why, citing their own figures"),
      },
      annotations: writes,
    },
    async ({ text, note }) => {
      try {
        const id = await suggestPolicy(db, { kind: "revision", text, note }, ipsPath);
        return json({ suggestionId: id, link: "/investments/policy", status: "Waiting for the owner to review it and save it with their PIN." });
      } catch (e) {
        return failed(e);
      }
    },
  );

  server.registerTool(
    "suggest_rule",
    {
      description:
        "Submits one Suggested rule: every Transaction whose merchant name or description contains `contains` (ignoring case) gets `category`. It applies only once the owner accepts it on the Transactions page, so say it's waiting for their Accept. Leafly refuses a rule that changes no Transaction or repeats a saved, waiting or rejected one.",
      inputSchema: {
        contains: z.string().max(100).describe("Text in the merchant name or description, matched ignoring case"),
        category: z.string().max(60).describe("The Category those Transactions should get; prefer an existing name"),
        reason: z.string().max(300).describe("One sentence for the owner: why this rule helps"),
      },
      annotations: writes,
    },
    async (a) => {
      try {
        const s = await suggestRule(db, env, a, rulesPath);
        return json({ suggestedRuleId: s.id, category: s.category, matchingTransactions: s.matching, transactionsItWouldChange: s.changing, status: "Waiting for the owner to accept or reject it on the Transactions page." });
      } catch (e) {
        return failed(e);
      }
    },
  );

  server.registerTool(
    "draft_proposal",
    {
      description:
        "Drafts a Proposal in a separate run, for the whole Portfolio (a rebalance toward the IPS's Target allocation) or one Asset class. Leafly prices each trade from a fresh quote and checks it against the IPS and the cash available. Takes a minute or two. The Proposal waits for the owner's review; an Approval needs their PIN.",
      inputSchema: { scope: z.enum(["portfolio", ...ASSET_CLASSES]).describe('"portfolio" for the whole Portfolio, or one Asset class') },
      annotations: writes,
    },
    async ({ scope }) => {
      try {
        const id = await generateProposal({ db, ...chat }, env, scope, await loadIps(ipsPath), now);
        const p = (await getProposal(db, env, id))!;
        return json({
          proposalId: id,
          link: `/proposals/${id}`,
          kind: p.kind,
          summary: p.summary,
          checks: p.checks,
          trades: p.trades.map((t) => ({ action: t.action, quantity: Number(t.quantity), ticker: t.tickerSymbol, account: t.account, limitPrice: num(t.limitPrice), estimatedValue: num(t.estimatedValue), problem: t.problem })),
          status: "Waiting for the owner's review.",
        });
      } catch (e) {
        return failed(e);
      }
    },
  );

  server.registerTool(
    "look_up_funds",
    {
      description:
        "Looks up every Fund whose Look-through allocation isn't confirmed yet in public factsheets, with its Expense ratio. A separate web search does it and sees only each Fund's name, Ticker symbol and type. Takes a minute or two. The owner must confirm each Fund on the Funds page (/investments/funds) before it counts.",
      annotations: { ...writes, idempotentHint: true },
    },
    async () => {
      const found = await lookUpFunds(db, env, chat.runner);
      return json({ fundsWithAllocationFound: found, link: "/investments/funds", status: "Waiting for the owner to confirm each Fund." });
    },
  );

  server.registerTool(
    "write_lesson",
    {
      description:
        "Writes the Lesson for one glossary term in a separate run, with the owner's current numbers, replacing any earlier one. Takes about a minute.",
      inputSchema: { term: z.string().max(80).describe('A glossary term, such as "Expense ratio"') },
      annotations: writes,
    },
    async ({ term }) => {
      const entry = allTerms().find((e) => e.term.toLowerCase() === term.trim().toLowerCase());
      if (!entry) return { isError: true, content: [{ type: "text" as const, text: `"${term}" isn't a glossary term. Lessons exist only for glossary terms.` }] };
      await writeLesson(db, env, entry, chat.runner);
      return json({ term: entry.term, link: `/learn/${termSlug(entry.term)}` });
    },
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
      annotations: writes,
    },
    async (a) => {
      try {
        const { id, currentValue } = await suggestGoal(db, env, a, now);
        return json({ suggestedGoalId: id, currentValue, status: "Waiting for the owner to accept or reject it in the app." });
      } catch (e) {
        return failed(e);
      }
    },
  );

  return server;
}
