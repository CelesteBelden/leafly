import { expect, test } from "vitest";
import { openDb } from "./db";
import { accounts, connections, holdings, securities } from "./db/schema";
import { accountsAwaitingHoldings, assetClassOf, groupPortfolio, type Allocation } from "./portfolio";

test("investment Accounts with no current Holdings are listed as waiting for them", async () => {
  const { db, close } = await openDb();
  const FID = "00000000-0000-4000-8000-000000000001";
  const BANK = "00000000-0000-4000-8000-000000000002";
  await db.insert(connections).values([
    { id: FID, plaidItemId: "i1", institutionId: "ins_12", institutionName: "Fidelity", kind: "investment", plaidEnv: "production" },
    { id: BANK, plaidItemId: "i2", institutionId: "ins_9", institutionName: "Bank", kind: "bank", plaidEnv: "production" },
  ]);
  await db.insert(accounts).values([
    { id: "401k", connectionId: FID, name: "Employee Investment Plan", type: "investment", subtype: "401k", currentBalance: "1234.5" },
    { id: "hsa", connectionId: FID, name: "Health Savings Account", type: "investment", subtype: "hsa", currentBalance: "0" },
    { id: "brk", connectionId: FID, name: "Brokerage", type: "investment", subtype: "brokerage", currentBalance: "100" },
    { id: "chk", connectionId: BANK, name: "Checking", type: "depository", currentBalance: "500" },
  ]);
  await db.insert(securities).values({ id: "vti", name: "VTI", tickerSymbol: "VTI", type: "etf" });
  await db.insert(holdings).values([
    { accountId: "brk", securityId: "vti", connectionId: FID, quantity: "1", institutionValue: "100" },
    // A Holding that's no longer held doesn't count.
    { accountId: "hsa", securityId: "vti", connectionId: FID, quantity: "1", institutionValue: "0", removedAt: new Date() },
  ]);
  expect(await accountsAwaitingHoldings(db, "production")).toEqual([
    { id: "401k", name: "Employee Investment Plan", subtype: "401k", institution: "Fidelity", currentBalance: 1234.5 },
    { id: "hsa", name: "Health Savings Account", subtype: "hsa", institution: "Fidelity", currentBalance: 0 },
  ]);
  expect(await accountsAwaitingHoldings(db, "sandbox")).toEqual([]);
  await close();
});

const h = (securityId: string, type: string, value: number, more: { sector?: string; isCashEquivalent?: boolean } = {}) => ({
  accountId: "acc",
  account: "401k",
  institution: "Fidelity",
  securityId,
  ticker: null,
  name: securityId,
  type,
  quantity: 1,
  price: value,
  value,
  sector: more.sector ?? null,
  isCashEquivalent: more.isCashEquivalent ?? null,
});

test("Securities that aren't Funds are placed by Plaid's type", () => {
  const c = (type: string, sector: string | null = null, cashEquivalent: boolean | null = null) =>
    assetClassOf({ type, sector, isCashEquivalent: cashEquivalent });
  expect(
    [c("equity"), c("equity", "Real Estate"), c("fixed income"), c("cash"), c("cryptocurrency"), c("derivative"), c("other", null, true), c("cryptocurrency", null, true)],
  ).toEqual(["Stocks", "Real estate", "Bonds", "Cash", "Crypto", "Other", "Cash", "Crypto"]);
});

test("Funds split by their Look-through allocation, or wait unsplit, never guessed", () => {
  const allocations = new Map<string, Allocation>([["tdf", { Stocks: 0.9, Bonds: 0.1 }]]);
  const p = groupPortfolio([h("aapl", "equity", 100), h("tdf", "mutual fund", 1000), h("vti", "etf", 500), h("tbill", "fixed income", 50)], allocations);
  const value = (c: string) => p.classes.find((x) => x.assetClass === c)!.value;
  expect(value("Stocks")).toBe(1000);
  expect(value("Bonds")).toBe(150);
  expect(p.classes.find((x) => x.assetClass === "Stocks")!.slices.map((s) => [s.securityId, s.sliceValue])).toEqual([
    ["tdf", 900],
    ["aapl", 100],
  ]);
  expect(p.unsplit.map((u) => u.securityId)).toEqual(["vti"]);
  expect(p.unsplitValue).toBe(500);
  expect(p.total).toBe(1650);
});
