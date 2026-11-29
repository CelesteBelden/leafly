import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type { AiRequest, AiRunner } from "./ai-runner";
import { openDb, type Db } from "./db";
import { lessons } from "./db/schema";
import { lookupSlug, lookupTerm, termSlug } from "./glossary";
import { latestLesson, parseLesson, writeLesson, type Lesson } from "./lessons";

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => ({ db, close } = await openDb()));
afterAll(() => close());
beforeEach(async () => {
  await db.delete(lessons);
});

const q = { question: "What is Cash flow?", choices: ["In minus out", "Your balance", "Your income"], answer: 0, explanation: "It's money in minus money out." };
const lesson: Lesson = { tldr: "In minus out.", analogy: "A bucket.", diagram: "flowchart LR\n A --> B", yourNumbers: "$382.54", knowledgeCheck: [q, q, q] };

const fakeRunner = (data: unknown, calls: AiRequest[] = []): AiRunner => ({
  stream: () => {
    throw new Error("unused");
  },
  run: async (r) => {
    calls.push(r);
    await new Promise((ok) => setTimeout(ok, 10));
    return { text: "", data };
  },
});

test("a Lesson needs every part, exactly three questions, and answers that point at a choice", () => {
  expect(parseLesson(lesson)).toEqual(lesson);
  expect(parseLesson({ ...lesson, diagram: "" })).toBeNull();
  expect(parseLesson({ ...lesson, knowledgeCheck: [q, q] })).toBeNull();
  expect(parseLesson({ ...lesson, knowledgeCheck: [q, q, { ...q, answer: 3 }] })).toBeNull();
});

test("writing stores a Lesson per environment, asks with a schema, and runs once per term at a time", async () => {
  const calls: AiRequest[] = [];
  const entry = lookupTerm("Cash flow");
  await Promise.all([writeLesson(db, "sandbox", entry, fakeRunner(lesson, calls)), writeLesson(db, "sandbox", entry, fakeRunner(lesson, calls))]);
  expect(calls).toHaveLength(1);
  expect(calls[0].prompt).toContain('"Cash flow"');
  expect(calls[0].schema).toMatchObject({ type: "object", required: expect.arrayContaining(["tldr", "knowledgeCheck"]) });
  expect((await latestLesson(db, "sandbox", "Cash flow"))?.lesson).toEqual(lesson);
  expect(await latestLesson(db, "production", "Cash flow")).toBeNull();

  await writeLesson(db, "sandbox", entry, fakeRunner({ ...lesson, tldr: "Newer." }));
  expect((await latestLesson(db, "sandbox", "Cash flow"))?.lesson.tldr).toBe("Newer.");
  await expect(writeLesson(db, "sandbox", entry, fakeRunner({ tldr: "half" }))).rejects.toThrow(/every part/);
});

test("every glossary term has a Lesson path that leads back to it", () => {
  expect(termSlug("Cash flow")).toBe("cash-flow");
  expect(lookupSlug("cash-flow")?.term).toBe("Cash flow");
  expect(lookupSlug("nope")).toBeUndefined();
});
