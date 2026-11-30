import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import type { AiRunner } from "./ai-runner";
import { ASSET_CLASSES, type Allocation, type AssetClass } from "./asset-classes";
import type { Db } from "./db";
import { accounts, connections, holdings, investmentTransactions, proposals, proposalTrades, securities } from "./db/schema";
import { confirmedAllocations, listFunds } from "./fund-facts";
import { drift, type Ips } from "./ips";
import type { Notifier } from "./notifier";
import { assetClassOf, loadPortfolio, type Portfolio } from "./portfolio";
import type { QuoteProvider } from "./quotes";
import { endOfNextTradingDay } from "./trading-days";

/**
 * Proposals (docs/adr/0002): Claude drafts trades as data, and this module prices them from
 * fresh quotes, checks them against the IPS and the cash available, and decides in code
 * whether the Proposal is Actionable or Educational.
 */

export const SECURITY_TYPES = ["stock", "etf", "mutual fund", "bond", "option", "crypto", "other"] as const;
type SecurityType = (typeof SECURITY_TYPES)[number];
/** Only these can be in an Actionable proposal (GLOSSARY.md). */
const APPROVABLE: SecurityType[] = ["stock", "etf", "mutual fund"];

export const DraftSchema = z.object({
  summary: z.string().describe("Markdown for the owner: what the trades do and why, citing the IPS"),
  ipsCitations: z.array(z.string()).describe("The IPS passages this Proposal follows, quoted word for word"),
  trades: z
    .array(
      z.object({
        accountId: z.string().describe("The Account's id from the list in the prompt"),
        tickerSymbol: z.string(),
        name: z.string(),
        securityType: z.enum(SECURITY_TYPES),
        action: z.enum(["buy", "sell"]),
        quantity: z.number().positive().describe("Shares (whole shares for stocks and ETFs)"),
        reason: z.string().describe("One sentence: why this trade"),
      }),
    )
    .max(12),
});
export type Draft = z.infer<typeof DraftSchema>;

/** A drafted trade, priced and matched to what Leafly knows. */
export type PricedTrade = Draft["trades"][number] & {
  securityId: string | null;
  orderType: "limit" | "end-of-day";
  quotePrice: number | null;
  quoteSource: string | null;
  quoteTakenAt: Date | null;
  quoteAsOf: string | null;
  limitPrice: number | null;
  estimatedValue: number | null;
  /** How the trade's value splits across Asset classes, when known. */
  split: Allocation | null;
  problem: string | null;
};

export type Check = { ok: boolean; message: string };

/** What the checks need to know about the Portfolio. */
export type Context = {
  portfolio: Portfolio;
  ips: Ips;
  /** Investment Accounts in this environment. */
  accounts: Map<string, { name: string }>;
  /** Shares held, by `${accountId}|${tickerSymbol}`. */
  held: Map<string, number>;
  /** Cash Holdings' value, by Account. */
  cash: Map<string, number>;
  /** Confirmed facts of Funds, by Ticker symbol. */
  funds: Map<string, { expenseRatio: number | null; broadIndex: boolean }>;
};

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const pts = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(Math.round(n * 1000) / 10)} pts`;
const cents = (n: number) => Math.round(n * 100) / 100;
/** A limit 0.5% beyond the quote, so a small move in the price doesn't stop the Order filling. */
export const limitFor = (action: "buy" | "sell", quote: number) => cents(action === "buy" ? quote * 1.005 : quote * 0.995);

/**
 * The code checks (docs/adr/0002): every trade approvable, the cash there to pay for buys, and
 * the Asset allocation afterwards no further from the Target allocation, within the IPS's
 * limits. Pure, for testing.
 */
export function checkProposal(ctx: Context, trades: PricedTrade[]): { checks: Check[]; actionable: boolean } {
  const checks: Check[] = [];
  if (trades.length === 0) checks.push({ ok: false, message: "There are no trades to act on." });
  for (const t of trades) if (t.problem) checks.push({ ok: false, message: `${t.action === "buy" ? "Buy" : "Sell"} ${t.tickerSymbol}: ${t.problem}` });

  // Cash: in each Account, buys must be covered by its cash plus what its sells raise.
  for (const [accountId, account] of ctx.accounts) {
    const mine = trades.filter((t) => t.accountId === accountId && t.estimatedValue !== null);
    const buys = mine.filter((t) => t.action === "buy").reduce((s, t) => s + t.estimatedValue!, 0);
    if (buys === 0) continue;
    const sells = mine.filter((t) => t.action === "sell").reduce((s, t) => s + t.estimatedValue!, 0);
    const cash = ctx.cash.get(accountId) ?? 0;
    checks.push(
      buys <= cash + sells + 0.005
        ? { ok: true, message: `Cash: ${account.name}'s buys of ${money(buys)} are covered by ${money(cash)} in cash and ${money(sells)} from sells.` }
        : { ok: false, message: `Cash: ${account.name}'s buys need ${money(buys)}, but it has ${money(cash)} in cash and ${money(sells)} from sells.` },
    );
  }

  // The Asset allocation afterwards, measured like Drift over the split part of the Portfolio.
  const priced = trades.filter((t) => t.estimatedValue !== null && t.split);
  if (priced.length === trades.length && trades.length > 0) {
    const before = drift(ctx.portfolio, ctx.ips.targets);
    const after = { ...ctx.portfolio, classes: ctx.portfolio.classes.map((c) => ({ ...c })) };
    const add = (c: AssetClass, v: number) => (after.classes.find((x) => x.assetClass === c)!.value += v);
    for (const t of priced) {
      const sign = t.action === "buy" ? 1 : -1;
      for (const c of ASSET_CLASSES) if (t.split![c]) add(c, sign * t.estimatedValue! * t.split![c]!);
      add("Cash", -sign * t.estimatedValue!);
    }
    const rows = drift(after, ctx.ips.targets);
    // drift() lists Asset classes in the same order every time, so rows line up with before.
    const change = (i: number) => `${pts(before[i].drift)} → ${pts(rows[i].drift)}`;
    const worse = rows.flatMap((r, i) => (r.outside && Math.abs(r.drift) > Math.abs(before[i].drift) + 0.0005 ? [i] : []));
    for (const i of worse) checks.push({ ok: false, message: `Target allocation: ${rows[i].assetClass} would move further from its Target (${change(i)}).` });
    if (worse.length === 0) {
      const moved = rows.flatMap((r, i) => (Math.abs(r.drift - before[i].drift) > 0.0005 ? [`${r.assetClass} ${change(i)}`] : []));
      checks.push({ ok: true, message: `Target allocation: no Asset class moves further from its Target${moved.length ? ` (${moved.join(", ")})` : ""}.` });
    }
  }

  // IPS limits on what's bought.
  const { maxExpenseRatio, maxSecurity } = ctx.ips.limits;
  for (const t of trades.filter((x) => x.action === "buy")) {
    const f = ctx.funds.get(t.tickerSymbol);
    if (maxExpenseRatio !== null && f?.expenseRatio != null && f.expenseRatio > maxExpenseRatio + 1e-12) {
      checks.push({ ok: false, message: `IPS limit: ${t.tickerSymbol}'s Expense ratio of ${Math.round(f.expenseRatio * 10000) / 100}% is above your ${Math.round(maxExpenseRatio * 10000) / 100}% limit.` });
    }
    if (maxSecurity !== null && t.estimatedValue !== null && !f?.broadIndex) {
      const now = ctx.portfolio.classes.flatMap((c) => c.slices).filter((s) => s.ticker === t.tickerSymbol && s.share === 1).reduce((s, h) => s + h.value, 0);
      const share = (now + t.estimatedValue) / ctx.portfolio.total;
      if (share > maxSecurity + 1e-9) checks.push({ ok: false, message: `IPS limit: buying ${t.tickerSymbol} would make it ${Math.round(share * 1000) / 10}% of the Portfolio, above your ${Math.round(maxSecurity * 100)}% single-Security limit.` });
    }
  }
  return { checks, actionable: checks.every((c) => c.ok) && trades.length > 0 };
}

/** Prices each drafted trade from a fresh quote and matches it to the Accounts and Holdings Leafly knows. */
export async function priceTrades(
  db: Db,
  ctx: Context,
  draft: Draft,
  quotes: QuoteProvider,
  allocations: Map<string, Allocation>,
  now: Date,
): Promise<PricedTrade[]> {
  const tickers = [...new Set(draft.trades.map((t) => t.tickerSymbol))];
  const known = tickers.length ? await db.select().from(securities).where(inArray(securities.tickerSymbol, tickers)) : [];
  const out: PricedTrade[] = [];
  for (const t of draft.trades) {
    const s = known.find((k) => k.tickerSymbol === t.tickerSymbol);
    const base: PricedTrade = {
      ...t,
      securityId: s?.id ?? null,
      orderType: t.securityType === "mutual fund" ? "end-of-day" : "limit",
      quotePrice: null,
      quoteSource: null,
      quoteTakenAt: null,
      quoteAsOf: null,
      limitPrice: null,
      estimatedValue: null,
      split: null,
      problem: null,
    };
    const problem = (p: string) => out.push({ ...base, problem: p });
    if (!ctx.accounts.has(t.accountId)) {
      problem("that isn't one of your investment Accounts.");
      continue;
    }
    if (!APPROVABLE.includes(t.securityType)) {
      problem(`${t.securityType === "option" ? "options are" : t.securityType === "crypto" ? "crypto is" : `a ${t.securityType} is`} for learning only, so this Proposal is Educational.`);
      continue;
    }
    if (t.securityType !== "mutual fund" && !Number.isInteger(t.quantity)) {
      problem("stocks and ETFs are ordered in whole shares.");
      continue;
    }
    if (t.action === "sell" && t.quantity > (ctx.held.get(`${t.accountId}|${t.tickerSymbol}`) ?? 0) + 1e-9) {
      problem("that's more shares than the Account holds, which would be short selling.");
      continue;
    }
    const type = t.securityType === "stock" ? "equity" : t.securityType;
    const q = await quotes.quote({ tickerSymbol: t.tickerSymbol, type, closePrice: s?.closePrice ?? null, closePriceAsOf: s?.closePriceAsOf ?? null }, now);
    if (!q) {
      problem("there's no fresh quote for it, so it can't be priced.");
      continue;
    }
    const isFund = t.securityType !== "stock";
    const split: Allocation | null = isFund
      ? (s && allocations.get(s.id)) || null
      : { [assetClassOf({ type: "equity", sector: s?.sector ?? null, isCashEquivalent: null })]: 1 };
    const limitPrice = t.securityType === "mutual fund" ? null : limitFor(t.action, q.price);
    out.push({
      ...base,
      quotePrice: q.price,
      quoteSource: q.source,
      quoteTakenAt: q.takenAt,
      quoteAsOf: q.asOf,
      limitPrice,
      estimatedValue: cents(t.quantity * (limitPrice ?? q.price)),
      split,
      problem: split ? null : `its Look-through allocation isn't confirmed, so its effect on the Target allocation can't be checked. Confirm it on the Funds page.`,
    });
  }
  return out;
}

/** Everything the checks and the prompt need, for one Plaid environment. */
export async function loadContext(db: Db, env: string, ips: Ips): Promise<{ ctx: Context; allocations: Map<string, Allocation> }> {
  const allocations = await confirmedAllocations(db);
  const portfolio = await loadPortfolio(db, env, allocations);
  const accountRows = await db
    .select({ id: accounts.id, name: accounts.name })
    .from(accounts)
    .innerJoin(connections, eq(connections.id, accounts.connectionId))
    .where(and(eq(connections.plaidEnv, env), isNull(connections.removedAt), eq(accounts.type, "investment")));
  const rows = await db
    .select({ accountId: holdings.accountId, ticker: securities.tickerSymbol, type: securities.type, quantity: holdings.quantity, value: holdings.institutionValue })
    .from(holdings)
    .innerJoin(securities, eq(securities.id, holdings.securityId))
    .where(and(isNull(holdings.removedAt), inArray(holdings.accountId, accountRows.map((a) => a.id).concat(""))));
  const held = new Map<string, number>();
  const cash = new Map<string, number>();
  for (const r of rows) {
    if (r.ticker) held.set(`${r.accountId}|${r.ticker}`, Number(r.quantity ?? 0));
    if (r.type === "cash") cash.set(r.accountId, (cash.get(r.accountId) ?? 0) + Number(r.value ?? 0));
  }
  const funds = new Map(
    (await listFunds(db, env))
      .filter((f) => f.ticker && f.facts?.confirmedAt)
      .map((f) => [f.ticker!, { expenseRatio: f.facts!.expenseRatio === null ? null : Number(f.facts!.expenseRatio) / 100, broadIndex: !!f.facts!.broadIndex }]),
  );
  return { ctx: { portfolio, ips, accounts: new Map(accountRows.map((a) => [a.id, { name: a.name }])), held, cash, funds }, allocations };
}

/** "portfolio" or an Asset class. */
export type Scope = "portfolio" | AssetClass;

/** A problem to show the owner as-is. */
export class ProposalError extends Error {}

const g = globalThis as typeof globalThis & { __leaflyProposing?: Promise<number> };

/** Has Claude draft a Proposal, checks and stores it, and notifies the owner. Returns its id. */
export function generateProposal(
  deps: { db: Db; runner: AiRunner; quotes: QuoteProvider; notifier: Notifier },
  env: string,
  scope: Scope,
  ips: Ips | null,
  now = new Date(),
): Promise<number> {
  if (g.__leaflyProposing) throw new ProposalError("Claude is already drafting a Proposal. Wait for it to finish.");
  g.__leaflyProposing = (async () => {
    if (!ips) throw new ProposalError("Proposals follow your IPS, and there isn't one yet. Work it out with Claude in the chat, or write it on the Policy page (/investments/policy).");
    const { db } = deps;
    const { ctx, allocations } = await loadContext(db, env, ips);
    const accountList = [...ctx.accounts].map(([id, a]) => `- ${a.name} (id ${id}): ${money(ctx.cash.get(id) ?? 0)} in cash`).join("\n");
    const task =
      scope === "portfolio"
        ? "Rebalance the whole Portfolio toward the IPS's Target allocation."
        : `Suggest trades for the ${scope} Asset class, keeping the whole Portfolio within the IPS's Target allocation.`;
    const { data } = await deps.runner.run({
      prompt: `Draft a Proposal. ${task}

The owner's IPS:

${ips.text}

Investment Accounts (trades must name one of these ids):
${accountList || "none"}

Use the leafly tools (get_asset_allocation, get_holdings, get_costs_and_concentration) for the current figures. Rules Leafly checks in code, so follow them:
- Only stocks, ETFs and mutual funds can be acted on, in whole shares for stocks and ETFs. Anything else (options, crypto, margin) makes the Proposal Educational: include it only to teach.
- A sell can't be more than the Account holds. Buys must be paid for by the Account's cash plus its sells.
- No Asset class may end up further from its Target. Buying a Fund whose Look-through allocation isn't confirmed can't be checked, so prefer Securities already held.
- Leafly sets each limit price from a fresh quote; don't give prices.
Cite the IPS word for word in ipsCitations, and explain the reasoning plainly in the summary, as you would to someone learning. Fewer, simpler trades are better.`,
      schema: z.toJSONSchema(DraftSchema, { target: "draft-07" }), // the CLI validates draft-07
    });
    const parsed = DraftSchema.safeParse(data);
    if (!parsed.success) throw new ProposalError("Claude's Proposal didn't come back in the right shape. Try again.");
    const trades = await priceTrades(db, ctx, parsed.data, deps.quotes, allocations, now);
    const { checks, actionable } = checkProposal(ctx, trades);
    const [row] = await db
      .insert(proposals)
      .values({
        plaidEnv: env,
        scope,
        kind: actionable ? "actionable" : "educational",
        summary: parsed.data.summary,
        ipsCitations: parsed.data.ipsCitations.slice(0, 10),
        checks,
        createdAt: now,
        expiresAt: endOfNextTradingDay(now),
      })
      .returning({ id: proposals.id });
    if (trades.length) {
      await db.insert(proposalTrades).values(
        trades.map((t) => ({
          proposalId: row.id,
          accountId: t.accountId,
          securityId: t.securityId,
          tickerSymbol: t.tickerSymbol.slice(0, 20),
          name: t.name.slice(0, 200),
          securityType: t.securityType,
          action: t.action,
          quantity: String(t.quantity),
          orderType: t.orderType,
          limitPrice: t.limitPrice === null ? null : String(t.limitPrice),
          quotePrice: t.quotePrice === null ? null : String(t.quotePrice),
          quoteSource: t.quoteSource,
          quoteTakenAt: t.quoteTakenAt,
          quoteAsOf: t.quoteAsOf,
          estimatedValue: t.estimatedValue === null ? null : String(t.estimatedValue),
          reason: t.reason.slice(0, 500),
          problem: t.problem,
        })),
      );
    }
    await deps.notifier.notify("New Proposal ready", `${actionable ? "An Actionable" : "An Educational"} Proposal for ${scope === "portfolio" ? "your whole Portfolio" : scope} is ready to review.`);
    return row.id;
  })().finally(() => (g.__leaflyProposing = undefined));
  return g.__leaflyProposing;
}

/** The status shown: a proposed Proposal past its expiry is expired. */
export const effectiveStatus = (p: { status: string; expiresAt: Date }, now = new Date()) =>
  p.status === "proposed" && now > p.expiresAt ? "expired" : p.status;

export async function listProposals(db: Db, env: string) {
  return db.select().from(proposals).where(eq(proposals.plaidEnv, env)).orderBy(desc(proposals.id));
}

export async function getProposal(db: Db, env: string, id: number) {
  const [p] = await db.select().from(proposals).where(and(eq(proposals.id, id), eq(proposals.plaidEnv, env)));
  if (!p) return null;
  const trades = await db
    .select({ trade: proposalTrades, account: accounts.name, accountSubtype: accounts.subtype, fillDate: investmentTransactions.date, fillPrice: investmentTransactions.price })
    .from(proposalTrades)
    .innerJoin(accounts, eq(accounts.id, proposalTrades.accountId))
    .leftJoin(investmentTransactions, eq(investmentTransactions.id, proposalTrades.fillTransactionId))
    .where(eq(proposalTrades.proposalId, id))
    .orderBy(proposalTrades.id);
  return { ...p, trades: trades.map((t) => ({ ...t.trade, account: t.account, accountSubtype: t.accountSubtype, fillDate: t.fillDate, fillPrice: t.fillPrice })) };
}

/**
 * The owner's Approval (the caller checks the PIN first). Only an Actionable proposal that
 * is still proposed and hasn't expired can be approved; that's enforced here, in code.
 */
export async function approveProposal(db: Db, env: string, id: number, now = new Date()): Promise<void> {
  const p = await getProposal(db, env, id);
  if (!p) throw new ProposalError("That Proposal doesn't exist.");
  const status = effectiveStatus(p, now);
  if (status !== "proposed") throw new ProposalError(`This Proposal is ${status}, so it can't be approved.`);
  if (p.kind !== "actionable" || p.trades.length === 0 || p.trades.some((t) => t.problem)) {
    throw new ProposalError("Only an Actionable proposal can receive an Approval.");
  }
  const [row] = await db
    .update(proposals)
    .set({ status: "approved", decidedAt: now })
    .where(and(eq(proposals.id, id), eq(proposals.status, "proposed")))
    .returning({ id: proposals.id });
  if (!row) throw new ProposalError("This Proposal was already decided.");
}

/** The owner rejects a Proposal that's still proposed (or has expired). */
export async function rejectProposal(db: Db, env: string, id: number, now = new Date()): Promise<void> {
  const [row] = await db
    .update(proposals)
    .set({ status: "rejected", decidedAt: now })
    .where(and(eq(proposals.id, id), eq(proposals.plaidEnv, env), eq(proposals.status, "proposed")))
    .returning({ id: proposals.id });
  if (!row) throw new ProposalError("This Proposal was already decided.");
}

/** Workplace Accounts trade on NetBenefits; the rest on Fidelity's trade pages. */
const WORKPLACE = new Set(["401k", "403b", "457b", "401a", "hsa", "keogh", "profit sharing plan", "thrift savings plan", "retirement"]);

/**
 * Where to place an Order ticket at Fidelity (docs/adr/0003). The owner signs in there; Leafly
 * never places Orders.
 */
export function fidelityLink(accountSubtype: string | null, securityType: string): string {
  if (accountSubtype && WORKPLACE.has(accountSubtype.toLowerCase())) return "https://nb.fidelity.com/";
  return securityType === "mutual fund" ? "https://digital.fidelity.com/ftgw/digital/trade-mutualfund" : "https://digital.fidelity.com/ftgw/digital/trade-equity";
}
