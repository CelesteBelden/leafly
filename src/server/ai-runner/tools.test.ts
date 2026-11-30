import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, expect, test } from "vitest";
import { openDb, type Db } from "../db";
import { accounts, connections, holdings, securities, transactions } from "../db/schema";
import { claudeArgs, runKind, WRITE_TOOLS, type AiRequest, type AiRunner } from ".";
import { createToolServer, maskDigits } from "./tools";

let db: Db;
let close: () => Promise<void>;
let client: Client;
/** Connected to the server a chat run gets, with the writing tools. */
let chat: Client;
const runs: AiRequest[] = [];
const LESSON = {
  tldr: "t",
  analogy: "a",
  diagram: "graph TD; A-->B",
  yourNumbers: "n",
  knowledgeCheck: [0, 1, 2].map((i) => ({ question: `q${i}`, choices: ["x", "y", "z"], answer: 0, explanation: "e" })),
};
// Answers each separate run a chat tool starts, by what it was asked.
const runner: AiRunner = {
  stream: () => {
    throw new Error("unused");
  },
  run: async (r) => {
    runs.push(r);
    if (r.web) {
      const allocation = { stocks: 100, bonds: 0, cash: 0, realEstate: 0, crypto: 0, other: 0 };
      return { text: "", data: { funds: [{ id: 1, allocation, expenseRatio: 0.03, broadIndex: true, asOf: null, sources: ["https://example.com/vti"], note: "A total-market Fund." }] } };
    }
    if (r.prompt.startsWith("Draft a Proposal")) return { text: "", data: { summary: "Nothing to change.", ipsCitations: [], trades: [] } };
    return { text: "", data: LESSON };
  },
};
const SANDBOX = "00000000-0000-4000-8000-000000000001";
const PROD = "00000000-0000-4000-8000-000000000002";

beforeAll(async () => {
  ({ db, close } = await openDb());
  await db.insert(connections).values([
    { id: SANDBOX, plaidItemId: "item-1", institutionId: "ins_1", institutionName: "First Platypus Bank", kind: "bank" },
    { id: PROD, plaidItemId: "item-2", institutionId: "ins_2", institutionName: "Real Bank", kind: "bank", plaidEnv: "production" },
  ]);
  await db.insert(accounts).values([
    { id: "chk", connectionId: SANDBOX, name: "Checking", officialName: "Jane Doe Premier Checking", mask: "0000", type: "depository", currentBalance: "1000" },
    { id: "brk", connectionId: SANDBOX, name: "Brokerage", mask: "1111", type: "investment", currentBalance: "5000" },
    { id: "card", connectionId: SANDBOX, name: "Card", mask: "3333", type: "credit", currentBalance: "200" },
    { id: "real", connectionId: PROD, name: "Real Checking", type: "depository", currentBalance: "99999" },
  ]);
  await db.insert(securities).values({ id: "sec-vti", name: "Vanguard Total Stock Market ETF", tickerSymbol: "VTI", type: "etf", closePrice: "250" });
  await db.insert(holdings).values({ accountId: "brk", securityId: "sec-vti", connectionId: SANDBOX, quantity: "20", institutionValue: "5000", costBasis: "4000" });
  await db.insert(transactions).values([
    { id: "t1", connectionId: SANDBOX, accountId: "chk", amount: "42.5", date: "2026-11-02", name: "ZELLE TO 123456789", pending: false, category: "Transfer out" },
    { id: "t2", connectionId: SANDBOX, accountId: "card", amount: "12", date: "2026-11-03", name: "STARBUCKS 0042", merchantName: "Starbucks", pending: false, category: "Food and drink" },
  ]);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const ips = path.join(mkdtempSync(path.join(os.tmpdir(), "leafly-tools-")), "investment-policy.md");
  writeFileSync(ips, readFileSync(path.join(process.cwd(), "data", "investment-policy.md.example"), "utf8"));
  const now = new Date("2026-11-29T12:00:00");
  await createToolServer(db, "sandbox", now, ips).connect(a);
  client = new Client({ name: "test", version: "1" });
  await client.connect(b);
  const [c, d] = InMemoryTransport.createLinkedPair();
  const tools = { runner, quotes: { quote: async () => null }, notifier: { notify: async () => {} } };
  await createToolServer(db, "sandbox", now, ips, tools, path.join(path.dirname(ips), "rules.json")).connect(c);
  chat = new Client({ name: "test-chat", version: "1" });
  await chat.connect(d);
});
afterAll(async () => {
  await client.close();
  await chat.close();
  await close();
});

const call = async (name: string, args: Record<string, unknown> = {}, on = client) => {
  const r = await on.callTool({ name, arguments: args });
  return JSON.parse((r.content as { text: string }[])[0].text);
};
const errorText = async (name: string, args: Record<string, unknown>) => {
  const r = await chat.callTool({ name, arguments: args });
  expect(r.isError, name).toBe(true);
  return (r.content as { text: string }[])[0].text;
};

const READS = [
  "get_asset_allocation", "get_balances", "get_categorization_rules", "get_costs_and_concentration", "get_goals", "get_holdings", "get_ips", "get_net_worth_history", "get_recurring_charges", "get_spending", "list_transactions",
];

test("every tool only reads, and only a chat run gets the writing tools (docs/adr/0012)", async () => {
  const { tools } = await client.listTools();
  expect(tools.map((t) => t.name).sort()).toEqual(READS);
  for (const t of tools) expect(t.annotations?.readOnlyHint, t.name).toBe(true);
  const all = (await chat.listTools()).tools;
  expect(all.map((t) => t.name).sort()).toEqual([...READS, ...WRITE_TOOLS].sort());
  for (const t of all) expect(t.annotations?.readOnlyHint, t.name).toBe(!(WRITE_TOOLS as readonly string[]).includes(t.name));
});

test("suggest_goal stores only a Suggested goal, and explains what it can't accept", async () => {
  const bad = await chat.callTool({ name: "suggest_goal", arguments: { name: "Save", measure: "balance", accountIds: ["card"], target: 500, reason: "" } });
  expect(bad.isError).toBe(true);
  expect((bad.content as { text: string }[])[0].text).toMatch(/Card isn't a bank or investment Account/);

  const r = await call("suggest_goal", { name: "Pay off the Card", measure: "debt", accountIds: ["card"], target: 0, targetDate: "2027-03-01", reason: "You owe $200." }, chat);
  expect(r).toMatchObject({ currentValue: "$200.00", status: expect.stringMatching(/Waiting for the owner/) });
  expect(await call("get_goals")).toEqual([
    expect.objectContaining({ id: r.suggestedGoalId, status: "suggested, waiting for the owner", name: "Pay off the Card", measures: "Amount owed on Card", target: "$0.00", now: "$200.00" }),
  ]);
});

test("balances total one environment and never send masks or official names", async () => {
  const r = await call("get_balances");
  expect(r.totals).toMatchObject({ cash: 1000, investments: 5000, creditCards: 200, netWorth: 5800 });
  expect(r.accounts).toHaveLength(3);
  const text = JSON.stringify(r);
  for (const leak of ["0000", "1111", "3333", "Jane Doe", "mask", "officialName"]) expect(text).not.toContain(leak);
});

test("holdings and spending summaries", async () => {
  const h = await call("get_holdings");
  expect(h).toMatchObject({ totalValue: 5000, holdings: [{ ticker: "VTI", quantity: 20, price: 250, costBasis: 4000, account: "Brokerage" }] });
  expect(await call("get_spending", { months: 1 })).toMatchObject({ months: [{ month: "2026-11", spending: 12 }], monthlyBudgets: [] });
});

test("Transactions come on request, with long digit runs masked", async () => {
  const r = await call("list_transactions", { from: "2026-11-01" });
  expect(r.transactions.map((t: { description: string }) => t.description)).toEqual(["STARBUCKS ••••", "ZELLE TO ••••"]);
  expect(r.hasMore).toBe(false);
  expect(maskDigits("ACH 12345 ref 99")).toBe("ACH •••• ref 99");
});

test("the CLI runs with no built-in tools and only Leafly's server, and the endpoint needs a live token", () => {
  const args = claudeArgs("http://127.0.0.1:3000/api/mcp", "tok");
  expect(args[args.indexOf("--tools") + 1]).toBe("");
  expect(args).toContain("--strict-mcp-config");
  expect(args[args.indexOf("--allowedTools") + 1]).toBe("mcp__leafly__*");
  // Only the AI panel's chat may use the writing tools.
  expect(args[args.indexOf("--disallowedTools") + 1].split(",")).toEqual(WRITE_TOOLS.map((t) => `mcp__leafly__${t}`));
  expect(claudeArgs("http://127.0.0.1:3000/api/mcp", "tok", undefined, false, true)).not.toContain("--disallowedTools");
  expect(JSON.parse(args[args.indexOf("--mcp-config") + 1]).mcpServers.leafly.headers.Authorization).toBe("Bearer tok");
  expect(runKind("Bearer tok")).toBeNull();
  expect(runKind(null)).toBeNull();
});

test("suggest_rule stores a Suggested rule only when it would change something", async () => {
  const r = await call("suggest_rule", { contains: "starbucks", category: "Coffee", reason: "Coffee is its own thing." }, chat);
  expect(r).toMatchObject({ category: "Coffee", matchingTransactions: 1, transactionsItWouldChange: 1, status: expect.stringMatching(/Transactions page/) });
  expect(await errorText("suggest_rule", { contains: "Starbucks", category: "coffee", reason: "" })).toMatch(/already waiting/);
  expect(await errorText("suggest_rule", { contains: "zelle", category: "Transfer out", reason: "" })).toMatch(/already in Transfer out/);
  expect((await call("get_categorization_rules")).suggestedRulesWaiting).toEqual([{ contains: "starbucks", category: "Coffee" }]);
});

test("the IPS tools only suggest: onboarding is for a first IPS, and a revision waits for the owner", async () => {
  const targets = [{ assetClass: "Stocks", targetPercent: 100, allowedDriftPercent: 5 }];
  expect(await errorText("draft_initial_ips", { goals: ["Retirement"], timeHorizon: "30 years", riskTolerance: "High", targets, rules: [], exclusions: [], note: "First." })).toMatch(
    /already has an IPS/,
  );
  const { ips } = await call("get_ips");
  expect(ips).toContain("## Target allocation");
  expect(await errorText("suggest_policy_revision", { text: ips.replace("| Stocks | 80% |", "| Stocks | 90% |"), note: "More stocks." })).toMatch(/adds up to 110%/);
  const r = await call("suggest_policy_revision", { text: ips.replace("Moderate.", "Moderate to high."), note: "You said you'd hold through a drop." }, chat);
  expect(r).toMatchObject({ link: "/investments/policy", status: expect.stringMatching(/PIN/) });
  expect((await call("get_ips")).waitingForOwner).toMatchObject({ kind: "revision", note: "You said you'd hold through a drop.", outOfDate: false });
  // The IPS itself is unchanged until the owner saves it.
  expect((await call("get_ips")).ips).toBe(ips);
});

test("the tools that start a run start a separate, read-only one and say where the result is", async () => {
  runs.length = 0;
  const p = await call("draft_proposal", { scope: "portfolio" }, chat);
  expect(p).toMatchObject({ link: `/proposals/${p.proposalId}`, trades: [], status: expect.stringMatching(/review/) });

  expect(await call("look_up_funds", {}, chat)).toMatchObject({ fundsWithAllocationFound: 1, link: "/investments/funds" });
  // The web run sees only public facts.
  expect(runs[1]).toMatchObject({ web: true, prompt: expect.stringContaining("Vanguard Total Stock Market ETF; Ticker symbol VTI; ETF") });
  expect(runs[1].prompt).not.toMatch(/Brokerage|5000/);

  expect(await call("write_lesson", { term: "expense ratio" }, chat)).toEqual({ term: "Expense ratio", link: "/learn/expense-ratio" });
  expect(await errorText("write_lesson", { term: "Moon money" })).toMatch(/isn't a glossary term/);
  // None of those runs is a chat run, so none of them gets the writing tools.
  expect(runs).toHaveLength(3);
  for (const r of runs) expect(r.chat).toBeUndefined();
});

test("the Asset allocation tool reports Drift from the IPS, with Funds not yet split apart", async () => {
  const r = await call("get_asset_allocation");
  expect(r.portfolioValue).toBe(5000);
  expect(r.fundsNotYetSplit).toEqual({ value: 5000, funds: ["Vanguard Total Stock Market ETF"] });
  expect(r.assetClasses.find((c: { assetClass: string }) => c.assetClass === "Stocks")).toMatchObject({ percent: 0, targetPercent: 80, driftPoints: -80, pastAllowedDrift: true });
  expect(JSON.stringify(r)).not.toMatch(/1111|mask/);
});

test("the costs and concentration tool reads the IPS's limits", async () => {
  const r = await call("get_costs_and_concentration");
  expect(r.limitsPercent).toEqual({ highestExpenseRatio: 0.2, largestSingleSecurity: 10, largestSector: 25 });
  expect(r.concentration.largestSecurities[0]).toMatchObject({ ticker: "VTI", percent: 100, aboveLimit: true });
  expect(r.expenseRatios.fundsWithoutConfirmedExpenseRatio).toBe(1);
});
