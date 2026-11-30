import { afterAll, beforeAll, expect, test } from "vitest";
import { budgetProgress, listBudgets, removeBudget, setBudget } from "./budgets";
import { openDb, type Db } from "./db";

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => ({ db, close } = await openDb()));
afterAll(() => close());

test("a Budget is set, changed and removed per environment, using the existing Category spelling", async () => {
  expect(await setBudget(db, "sandbox", "  food AND drink ", 300)).toEqual({ category: "Food and drink", monthly: 300 });
  await setBudget(db, "sandbox", "Food and drink", 250.555);
  await setBudget(db, "sandbox", "Hobbies", 40);
  await setBudget(db, "production", "Travel", 100);
  expect(await listBudgets(db, "sandbox")).toEqual([{ category: "Food and drink", monthly: 250.56 }, { category: "Hobbies", monthly: 40 }]);
  await removeBudget(db, "sandbox", "Hobbies");
  expect(await listBudgets(db, "sandbox")).toEqual([{ category: "Food and drink", monthly: 250.56 }]);
  await expect(setBudget(db, "sandbox", "Travel", 0)).rejects.toThrow(/above \$0/);
  await expect(setBudget(db, "sandbox", " ", 10)).rejects.toThrow(/Choose a Category/);
});

test("progress compares each Budget with the month's spending, most used first", () => {
  const month = { month: "2026-11", income: 500, incomeSources: [], spending: 117, cashFlow: 383, categories: [{ category: "Entertainment", amount: 89.4 }, { category: "Food and drink", amount: 16.33 }] };
  expect(budgetProgress(month, [{ category: "Food and drink", monthly: 100 }, { category: "Entertainment", monthly: 60 }, { category: "Travel", monthly: 50 }])).toEqual([
    { category: "Entertainment", monthly: 60, spent: 89.4, left: -29.4, over: true },
    { category: "Food and drink", monthly: 100, spent: 16.33, left: 83.67, over: false },
    { category: "Travel", monthly: 50, spent: 0, left: 50, over: false },
  ]);
});
