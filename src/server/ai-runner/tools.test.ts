import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, expect, test } from "vitest";
import { openDb, type Db } from "../db";
import { accounts, connections, holdings, securities, transactions } from "../db/schema";
import { claudeArgs, isRunAuthorized } from ".";
import { createToolServer, maskDigits } from "./tools";

let db: Db;
let close: () => Promise<void>;
let client: Client;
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
  await createToolServer(db, "sandbox", new Date("2026-11-29T12:00:00"), ips).connect(a);
  client = new Client({ name: "test", version: "1" });
  await client.connect(b);
});
afterAll(async () => {
  await client.close();
  await close();
});

const call = async (name: string, args: Record<string, unknown> = {}) => {
  const r = await client.callTool({ name, arguments: args });
  return JSON.parse((r.content as { text: string }[])[0].text);
};

test("every tool is read-only except suggest_goal (docs/adr/0011)", async () => {
  const { tools } = await client.listTools();
  expect(tools.map((t) => t.name).sort()).toEqual([
    "get_asset_allocation", "get_balances", "get_costs_and_concentration", "get_goals", "get_holdings", "get_net_worth_history", "get_recurring_charges", "get_spending", "list_transactions", "suggest_goal",
  ]);
  for (const t of tools) expect(t.annotations?.readOnlyHint, t.name).toBe(t.name !== "suggest_goal");
});

test("suggest_goal stores only a Suggested goal, and explains what it can't accept", async () => {
  const bad = await client.callTool({ name: "suggest_goal", arguments: { name: "Save", measure: "balance", accountIds: ["card"], target: 500, reason: "" } });
  expect(bad.isError).toBe(true);
  expect((bad.content as { text: string }[])[0].text).toMatch(/Card isn't a bank or investment Account/);

  const r = await call("suggest_goal", { name: "Pay off the Card", measure: "debt", accountIds: ["card"], target: 0, targetDate: "2027-03-01", reason: "You owe $200." });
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
  // Only the AI panel's chat may suggest Goals.
  expect(args[args.indexOf("--disallowedTools") + 1]).toBe("mcp__leafly__suggest_goal");
  expect(claudeArgs("http://127.0.0.1:3000/api/mcp", "tok", undefined, false, true)).not.toContain("--disallowedTools");
  expect(JSON.parse(args[args.indexOf("--mcp-config") + 1]).mcpServers.leafly.headers.Authorization).toBe("Bearer tok");
  expect(isRunAuthorized("Bearer tok")).toBe(false);
  expect(isRunAuthorized(null)).toBe(false);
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
