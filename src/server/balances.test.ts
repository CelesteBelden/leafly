import { expect, test } from "vitest";
import { formatMoneyTile, summarizeBalances } from "./balances";

test("assets minus liabilities, with credit cards and loans owed", () => {
  const s = summarizeBalances([
    { type: "depository", currentBalance: "1200.50" },
    { type: "depository", currentBalance: "300" },
    { type: "investment", currentBalance: "23000" },
    { type: "credit", currentBalance: "410.25" },
    { type: "loan", currentBalance: "5000" },
    { type: "other", currentBalance: "100" },
  ]);
  expect(s).toEqual({
    cash: 1500.5,
    investments: 23000,
    otherAssets: 100,
    creditCards: 410.25,
    loans: 5000,
    assets: 24600.5,
    liabilities: 5410.25,
    netWorth: 19190.25,
  });
});

test("missing balances count as zero", () => {
  expect(summarizeBalances([{ type: "depository", currentBalance: null }]).netWorth).toBe(0);
});

test("a credit card in credit (negative owed) raises net worth", () => {
  expect(summarizeBalances([{ type: "credit", currentBalance: "-20" }]).netWorth).toBe(20);
});

test("tile money is exact below $100K and compact above", () => {
  expect(formatMoneyTile(1234.56)).toBe("$1,235");
  expect(formatMoneyTile(412_345)).toBe("$412.3K");
  expect(formatMoneyTile(4_200_000)).toBe("$4.2M");
  expect(formatMoneyTile(-5000)).toBe("-$5,000");
});
