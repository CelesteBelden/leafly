import { afterAll, beforeAll, expect, test } from "vitest";
import type { AiRequest, AiRunner } from "./ai-runner";
import { openDb, type Db } from "./db";
import { accounts, connections, holdings, securities } from "./db/schema";
import { saveFundFacts } from "./fund-facts";
import { parseLimits, parseTargets, type Ips } from "./ips";
import { approveProposal, checkProposal, fidelityLink, generateProposal, getProposal, limitFor, loadContext, rejectProposal, type Draft, type PricedTrade } from "./proposals";
import type { QuoteProvider } from "./quotes";

let db: Db;
let close: () => Promise<void>;
const C = "00000000-0000-4000-8000-000000000001";
const now = new Date("2026-11-30T15:00:00Z");

const ipsText = `## Target allocation

| Asset class | Target | Allowed drift |
|---|---|---|
| Stocks | 60% | ±5% |
| Bonds | 30% | ±5% |
| Cash | 10% | ±5% |

## Limits

| Limit | Value |
|---|---|
| Highest Expense ratio | 0.20% |
| Largest single Security | 50% |
`;
const ips: Ips = { text: ipsText, targets: parseTargets(ipsText), limits: parseLimits(ipsText) };

beforeAll(async () => {
  ({ db, close } = await openDb());
  await db.insert(connections).values({ id: C, plaidItemId: "i", institutionId: "ins", institutionName: "Fidelity", kind: "investment" });
  await db.insert(accounts).values([
    { id: "k", connectionId: C, name: "Plaid 401k", type: "investment" },
    { id: "chk", connectionId: C, name: "Checking", type: "depository" },
  ]);
  await db.insert(securities).values([
    { id: "sbsi", name: "Southside Bancshares", tickerSymbol: "SBSI", type: "equity", closePrice: "40" },
    { id: "bnd", name: "Total Bond ETF", tickerSymbol: "BND", type: "etf", closePrice: "70" },
    { id: "usd", name: "U S Dollar", tickerSymbol: null, type: "cash", closePrice: "1" },
  ]);
  // $8,000 stocks, $0 bonds, $2,000 cash: Stocks +20 pts, Bonds −30 pts.
  await db.insert(holdings).values([
    { accountId: "k", securityId: "sbsi", connectionId: C, quantity: "200", institutionValue: "8000" },
    { accountId: "k", securityId: "bnd", connectionId: C, quantity: "0.0001", institutionValue: "0.01" },
    { accountId: "k", securityId: "usd", connectionId: C, quantity: "2000", institutionValue: "2000" },
  ]);
  await saveFundFacts(db, "bnd", { Bonds: 100 }, 0.03, true);
});
afterAll(() => close());

const quotes: QuoteProvider = { quote: async (s) => (s.tickerSymbol === "NOPE" ? null : { price: Number(s.closePrice ?? 100), source: "close", takenAt: now, asOf: "2026-11-27" }) };
const runner = (draft: Draft, calls: AiRequest[] = []): AiRunner => ({
  stream: () => {
    throw new Error("unused");
  },
  run: async (r) => (calls.push(r), { text: "", data: draft }),
});
const trade = (over: Partial<Draft["trades"][number]>): Draft["trades"][number] => ({
  accountId: "k", tickerSymbol: "BND", name: "Total Bond ETF", securityType: "etf", action: "buy", quantity: 10, reason: "More bonds.", ...over,
});
const draft = (trades: Draft["trades"]): Draft => ({ summary: "Rebalance toward the Target.", ipsCitations: ["| Bonds | 30% | ±5% |"], trades });
const silent = { notify: async () => {} };

test("limit prices sit 0.5% beyond the quote", () => {
  expect(limitFor("buy", 100)).toBe(100.5);
  expect(limitFor("sell", 100)).toBe(99.5);
});

test("a rebalance that sells stocks to buy bonds, paid for by its sells, is Actionable", async () => {
  const notes: string[] = [];
  const calls: AiRequest[] = [];
  const id = await generateProposal(
    { db, runner: runner(draft([trade({ tickerSymbol: "SBSI", name: "Southside", securityType: "stock", action: "sell", quantity: 50 }), trade({ quantity: 30 })]), calls), quotes, notifier: { notify: async (t, b) => void notes.push(`${t}: ${b}`) } },
    "sandbox",
    "portfolio",
    ips,
    now,
  );
  const p = (await getProposal(db, "sandbox", id))!;
  expect(p.kind).toBe("actionable");
  expect(p.expiresAt.toISOString()).toBe("2026-12-01T21:00:00.000Z");
  expect(p.trades.map((t) => [t.action, t.tickerSymbol, t.limitPrice, t.estimatedValue, t.quoteSource])).toEqual([
    ["sell", "SBSI", "39.8000", "1990.0000", "close"],
    ["buy", "BND", "70.3500", "2110.5000", "close"],
  ]);
  expect(notes).toEqual(["New Proposal ready: An Actionable Proposal for your whole Portfolio is ready to review."]);
  expect(calls[0].prompt).toContain("Plaid 401k (id k): $2,000.00 in cash");
  expect(calls[0].prompt).not.toContain("Checking");
});

test("options, short selling, unpriced trades and unknown Accounts make a Proposal Educational", async () => {
  const id = await generateProposal(
    {
      db,
      runner: runner(draft([
        trade({ tickerSymbol: "SBSI", securityType: "option", quantity: 1 }),
        trade({ tickerSymbol: "SBSI", securityType: "stock", action: "sell", quantity: 500 }),
        trade({ tickerSymbol: "NOPE", securityType: "stock" }),
        trade({ accountId: "chk" }),
        trade({ quantity: 1.5 }),
      ])),
      quotes,
      notifier: silent,
    },
    "sandbox",
    "Bonds",
    ips,
    now,
  );
  const p = (await getProposal(db, "sandbox", id))!;
  expect(p.kind).toBe("educational");
  expect(p.trades.map((t) => t.problem)).toEqual([
    "options are for learning only, so this Proposal is Educational.",
    "that's more shares than the Account holds, which would be short selling.",
    "there's no fresh quote for it, so it can't be priced.",
    "that isn't one of your investment Accounts.",
    "stocks and ETFs are ordered in whole shares.",
  ]);
});

test("checks catch buys the cash can't cover and trades that move an Asset class further from its Target", async () => {
  const { ctx } = await loadContext(db, "sandbox", ips);
  const priced = (over: Partial<PricedTrade>): PricedTrade => ({
    ...trade({}), securityId: "bnd", orderType: "limit", quotePrice: 70, quoteSource: "close", quoteTakenAt: now, quoteAsOf: null, limitPrice: 70.35, estimatedValue: 703.5, split: { Bonds: 1 }, problem: null, ...over,
  });
  // Buying $3,000 of stocks: no cash for it, and Stocks drifts further.
  const r = checkProposal(ctx, [priced({ tickerSymbol: "SBSI", securityType: "stock", estimatedValue: 3000, split: { Stocks: 1 } })]);
  expect(r.actionable).toBe(false);
  expect(r.checks.filter((c) => !c.ok).map((c) => c.message)).toEqual([
    "Cash: Plaid 401k's buys need $3,000.00, but it has $2,000.00 in cash and $0.00 from sells.",
    "Target allocation: Stocks would move further from its Target (+20 pts → +50 pts).",
    "Target allocation: Cash would move further from its Target (+10 pts → −20 pts).",
    "IPS limit: buying SBSI would make it 110% of the Portfolio, above your 50% single-Security limit.",
  ]);
  // A small bond buy within the cash is fine.
  expect(checkProposal(ctx, [priced({})]).actionable).toBe(true);
  expect(checkProposal(ctx, []).actionable).toBe(false);
});

test("without an IPS there's no Proposal", async () => {
  await expect(generateProposal({ db, runner: runner(draft([])), quotes, notifier: silent }, "sandbox", "portfolio", null, now)).rejects.toThrow(/create data\/investment-policy.md/);
});

test("only an unexpired Actionable proposal can be approved, once; any proposed one can be rejected", async () => {
  const make = (trades: Draft["trades"]) =>
    generateProposal({ db, runner: runner(draft(trades)), quotes, notifier: silent }, "sandbox", "portfolio", ips, now);
  const good = () => make([trade({ quantity: 10 })]);

  const a = await good();
  await expect(approveProposal(db, "sandbox", a, new Date("2026-12-01T22:00:00Z"))).rejects.toThrow(/is expired/);
  await approveProposal(db, "sandbox", a, now);
  expect((await getProposal(db, "sandbox", a))?.status).toBe("approved");
  await expect(approveProposal(db, "sandbox", a, now)).rejects.toThrow(/is approved/);
  await expect(approveProposal(db, "production", a, now)).rejects.toThrow(/doesn't exist/);

  const e = await make([trade({ securityType: "option", quantity: 1 })]);
  await expect(approveProposal(db, "sandbox", e, now)).rejects.toThrow(/Only an Actionable proposal/);
  await rejectProposal(db, "sandbox", e, now);
  expect((await getProposal(db, "sandbox", e))?.status).toBe("rejected");
  await expect(rejectProposal(db, "sandbox", e, now)).rejects.toThrow(/already decided/);
});

test("Order tickets link to NetBenefits for workplace Accounts and Fidelity's trade pages otherwise", () => {
  expect(fidelityLink("401k", "etf")).toBe("https://nb.fidelity.com/");
  expect(fidelityLink("ira", "etf")).toBe("https://digital.fidelity.com/ftgw/digital/trade-equity");
  expect(fidelityLink(null, "mutual fund")).toBe("https://digital.fidelity.com/ftgw/digital/trade-mutualfund");
});
