import { afterAll, beforeAll, expect, test } from "vitest";
import { markConceptCardSeen, seenConceptCards } from "./concept-cards";
import { openDb, type Db } from "./db";

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => ({ db, close } = await openDb()));
afterAll(() => close());

test("a Concept card is recorded once, however often it's marked", async () => {
  expect(await seenConceptCards(db)).toEqual([]);
  await markConceptCardSeen(db, "Net worth");
  await markConceptCardSeen(db, "Net worth");
  await markConceptCardSeen(db, "Cash flow");
  expect((await seenConceptCards(db)).sort()).toEqual(["Cash flow", "Net worth"]);
});

