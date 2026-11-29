import { afterAll, beforeAll, expect, test } from "vitest";
import { openDb, type Db } from "./db";
import { lessons } from "./db/schema";
import type { GlossaryEntry } from "./glossary";
import { levels, passedTerms, recordKnowledgeCheck } from "./learning";

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => ({ db, close } = await openDb()));
afterAll(() => close());

const q = (answer: number) => ({ question: "?", choices: ["a", "b", "c"], answer, explanation: "." });
const content = { tldr: "t", analogy: "a", diagram: "flowchart LR\n A-->B", yourNumbers: "n", knowledgeCheck: [q(0), q(1), q(2)] };

test("a Knowledge check is scored on the server, and two of three right passes it", async () => {
  const [{ id }] = await db.insert(lessons).values({ plaidEnv: "sandbox", term: "Cash flow", content }).returning();
  expect(await recordKnowledgeCheck(db, id, [0, 0, 0])).toEqual({ correct: 1, total: 3, passed: false });
  expect(await passedTerms(db)).toEqual(new Set());
  expect(await recordKnowledgeCheck(db, id, [0, 1, 0])).toEqual({ correct: 2, total: 3, passed: true });
  expect(await passedTerms(db)).toEqual(new Set(["Cash flow"]));
  expect(await recordKnowledgeCheck(db, id, [0, 1])).toBeNull();
  expect(await recordKnowledgeCheck(db, 999_999, [0, 1, 2])).toBeNull();
});

test("a topic's Level counts its passed terms", () => {
  const e = (term: string, section: string): GlossaryEntry => ({ term, section, definition: "", avoid: [] });
  const topics = levels([e("Cash flow", "Spending"), e("Category", "Spending"), e("Holding", "Investments")], new Set(["Cash flow"]));
  expect(topics).toEqual([
    { topic: "Spending", level: 1, terms: [{ term: "Cash flow", passed: true }, { term: "Category", passed: false }] },
    { topic: "Investments", level: 0, terms: [{ term: "Holding", passed: false }] },
  ]);
});
