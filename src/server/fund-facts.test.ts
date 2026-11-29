import { afterAll, beforeAll, expect, test } from "vitest";
import { claudeArgs, type AiRequest, type AiRunner } from "./ai-runner";
import { openDb, type Db } from "./db";
import { accounts, connections, holdings, securities } from "./db/schema";
import { confirmedAllocations, confirmFundFacts, listFunds, lookUpFunds, saveFundFacts, toAllocation } from "./fund-facts";

let db: Db;
let close: () => Promise<void>;
const C = "00000000-0000-4000-8000-000000000001";

beforeAll(async () => {
  ({ db, close } = await openDb());
  await db.insert(connections).values({ id: C, plaidItemId: "i", institutionId: "ins", institutionName: "Fidelity", kind: "investment" });
  await db.insert(accounts).values({ id: "k", connectionId: C, name: "Jane's 401k", type: "investment" });
  await db.insert(securities).values([
    { id: "vti", name: "Vanguard Total Stock Market ETF", tickerSymbol: "VTI", type: "etf" },
    { id: "plan", name: "NH PORTFOLIO 1055", tickerSymbol: null, type: "mutual fund" },
    { id: "aapl", name: "Apple", tickerSymbol: "AAPL", type: "equity" },
  ]);
  await db.insert(holdings).values([
    { accountId: "k", securityId: "vti", connectionId: C, institutionValue: "5000" },
    { accountId: "k", securityId: "plan", connectionId: C, institutionValue: "1373.69" },
    { accountId: "k", securityId: "aapl", connectionId: C, institutionValue: "300" },
  ]);
});
afterAll(() => close());

const pct = (stocks: number, bonds = 0, cash = 0) => ({ stocks, bonds, cash, realEstate: 0, crypto: 0, other: 0 });

test("percentages become an Allocation only when they add up to 100", () => {
  expect(toAllocation({ Stocks: 60, Bonds: 40 })).toEqual({ Stocks: 0.6, Bonds: 0.4 });
  expect(toAllocation({ Stocks: 60, Bonds: 40.5 })?.Stocks).toBeCloseTo(60 / 100.5);
  expect(toAllocation({ Stocks: 60, Bonds: 30 })).toBeNull();
  expect(toAllocation({ Stocks: 110, Bonds: -10 })).toBeNull();
});

test("a web run looks Funds up from public facts only; nothing counts until confirmed", async () => {
  const calls: AiRequest[] = [];
  const runner: AiRunner = {
    stream: () => {
      throw new Error("unused");
    },
    run: async (r) => {
      calls.push(r);
      return {
        text: "",
        data: {
          funds: [
            { id: 1, allocation: pct(99.5, 0, 0.5), expenseRatio: 0.03, broadIndex: true, asOf: "2026-09-30", sources: ["https://investor.vanguard.com/vti", "javascript:alert(1)"], note: "A US total-market index Fund." },
            { id: 2, allocation: null, expenseRatio: null, broadIndex: false, asOf: null, sources: [], note: "Couldn't identify this workplace Fund." },
            { id: 9, allocation: pct(100), expenseRatio: 0, broadIndex: false, asOf: null, sources: [], note: "No such Fund." },
          ],
        },
      };
    },
  };
  expect(await lookUpFunds(db, "sandbox", runner)).toBe(1);
  expect(calls[0].web).toBe(true);
  expect(calls[0].prompt).toContain("Ticker symbol VTI");
  expect(calls[0].prompt).toContain("NH PORTFOLIO 1055; no Ticker symbol");
  for (const leak of ["5000", "1373", "Jane", "401k", "Apple"]) expect(calls[0].prompt).not.toContain(leak);

  const funds = await listFunds(db, "sandbox");
  expect(funds.map((f) => f.securityId)).toEqual(["vti", "plan"]);
  expect(funds[0].facts).toMatchObject({ allocation: { Stocks: 0.995, Cash: 0.005 }, expenseRatio: "0.0300", broadIndex: true, sources: ["https://investor.vanguard.com/vti"], confirmedAt: null });
  expect(await confirmedAllocations(db)).toEqual(new Map());

  await confirmFundFacts(db, "vti");
  await expect(confirmFundFacts(db, "plan")).rejects.toThrow(/no Look-through allocation/);
  await expect(saveFundFacts(db, "plan", { Stocks: 50 }, null)).rejects.toThrow(/add up to 100/);
  await saveFundFacts(db, "plan", { Stocks: 70, Bonds: 30 }, 0.1);
  expect(await confirmedAllocations(db)).toEqual(new Map([["vti", { Stocks: 0.995, Cash: 0.005 }], ["plan", { Stocks: 0.7, Bonds: 0.3 }]]));

  // Confirmed Funds aren't looked up again.
  expect(await lookUpFunds(db, "sandbox", runner)).toBe(0);
  expect(calls).toHaveLength(1);
});

test("a web run gets only WebSearch and WebFetch, no Leafly server and its own prompt", () => {
  const args = claudeArgs("http://x/api/mcp", "t", undefined, true);
  expect(args[args.indexOf("--tools") + 1]).toBe("WebSearch,WebFetch");
  expect(args[args.indexOf("--allowedTools") + 1]).toBe("WebSearch,WebFetch");
  expect(JSON.parse(args[args.indexOf("--mcp-config") + 1])).toEqual({ mcpServers: {} });
  expect(args[args.indexOf("--system-prompt") + 1]).not.toContain("leafly tools");
});
