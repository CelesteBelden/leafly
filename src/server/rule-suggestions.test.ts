import { mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { addRule } from "./categories";
import { openDb, type Db } from "./db";
import { accounts, connections, transactions } from "./db/schema";
import { decideSuggestion, merchantSummary, pendingSuggestions, ruleOverview, suggestRule } from "./rule-suggestions";

let db: Db;
let close: () => Promise<void>;
const file = path.join(mkdtempSync(path.join(os.tmpdir(), "leafly-rules-")), "rules.json");
const C = "00000000-0000-4000-8000-000000000001";

beforeAll(async () => {
  ({ db, close } = await openDb());
  await db.insert(connections).values({ id: C, plaidItemId: "i", institutionId: "ins", institutionName: "Bank", kind: "bank" });
  await db.insert(accounts).values({ id: "chk", connectionId: C, name: "Checking", type: "depository" });
  const tx = (id: string, name: string, merchantName: string | null, category: string) =>
    ({ id, connectionId: C, accountId: "chk", amount: "5", date: "2026-11-01", name, merchantName, pending: false, category });
  await db.insert(transactions).values([
    tx("a", "SQ *BLUE BOTTLE 123456", "Blue Bottle", "General merchandise"),
    tx("b", "SQ *BLUE BOTTLE 654321", "Blue Bottle", "Food and drink"),
    tx("c", "UBER TRIP", "Uber", "Transportation"),
  ]);
  await addRule({ contains: "netflix", category: "Entertainment" }, file);
});
afterAll(() => close());

const s = (contains: string, category: string) => suggestRule(db, "sandbox", { contains, category, reason: "Because." }, file);

test("the merchant summary groups by merchant and masks long numbers", () => {
  const text = merchantSummary([
    { name: "SQ *BLUE BOTTLE 123456", merchantName: "Blue Bottle", category: "Food and drink", detailed: null },
    { name: "SQ *BLUE BOTTLE 654321", merchantName: "Blue Bottle", category: "General merchandise", detailed: null },
  ]);
  expect(text).toContain('merchant "Blue Bottle", description "SQ *BLUE BOTTLE ••••": 2 Transactions; Categories: Food and drink ×1, General merchandise ×1');
  expect(text).not.toMatch(/123456/);
});

test("only useful, new Suggested rules are kept; accepting saves the rule, rejecting stops it coming back", async () => {
  // Kept, with the existing spelling of the Category.
  expect(await s("blue bottle", "food and drink")).toMatchObject({ contains: "blue bottle", category: "Food and drink", matching: 2, changing: 1 });
  await expect(s("uber", "Transportation")).rejects.toThrow(/already in Transportation/);
  await expect(s("Netflix", "Entertainment")).rejects.toThrow(/already saved/);
  await expect(s("zzz", "Travel")).rejects.toThrow(/No Transaction contains/);
  await expect(s("x", "Travel")).rejects.toThrow(/2 to 100 characters/);
  await expect(s("Blue Bottle", "Food and drink")).rejects.toThrow(/already waiting/);

  const [p] = await pendingSuggestions(db, "sandbox");
  expect(p).toMatchObject({ contains: "blue bottle", category: "Food and drink", matching: 2, changing: 1 });
  expect(await decideSuggestion(db, "sandbox", p.id, true, file)).toMatch(/1 Transaction changed to Food and drink/);
  expect(JSON.parse(readFileSync(file, "utf8")).rules.at(-1)).toEqual({ contains: "blue bottle", category: "Food and drink" });
  await expect(decideSuggestion(db, "sandbox", p.id, true, file)).rejects.toThrow(/already decided/);

  const q = await s("uber trip", "Travel");
  expect(await decideSuggestion(db, "sandbox", q.id, false, file)).toMatch(/won't suggest/);
  expect(JSON.parse(readFileSync(file, "utf8")).rules).toHaveLength(2);
  await expect(s("Uber Trip", "travel")).rejects.toThrow(/rejected that rule before/);

  expect(await ruleOverview(db, "sandbox", file)).toMatchObject({
    savedRules: [{ contains: "netflix" }, { contains: "blue bottle" }],
    suggestedRulesWaiting: [],
    suggestedRulesRejected: [{ contains: "uber trip", category: "Travel" }],
    merchants: expect.stringContaining('merchant "Uber"'),
  });
});
