import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { openDb, type Db } from "./db";
import { compare, diffLines, listRevisions, savePolicyRevision, withTargets } from "./policy";

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => ({ db, close } = await openDb()));
afterAll(() => close());

const example = readFileSync(path.join(process.cwd(), "data", "investment-policy.md.example"), "utf8");

test("the line diff marks what was added and removed", () => {
  expect(diffLines("a\nb\nc", "a\nB\nc\nd")).toEqual([
    { kind: "same", text: "a" },
    { kind: "removed", text: "b" },
    { kind: "added", text: "B" },
    { kind: "same", text: "c" },
    { kind: "added", text: "d" },
  ]);
});

test("adopting a Strategy rewrites only the Target allocation, keeping allowed drifts", () => {
  const next = withTargets(example, { Stocks: 0.6, Bonds: 0.4 });
  expect(next).toContain("| Stocks | 60% | ±5% |\n| Bonds | 40% | ±5% |");
  expect(next).not.toContain("| Cash | 5% | ±3% |");
  expect(next).toContain("## Limits");
  const c = compare(example, next);
  expect(c.targets).toEqual([
    { assetClass: "Stocks", before: 0.8, after: 0.6, driftBefore: 0.05, driftAfter: 0.05 },
    { assetClass: "Bonds", before: 0.15, after: 0.4, driftBefore: 0.05, driftAfter: 0.05 },
    { assetClass: "Cash", before: 0.05, after: null, driftBefore: 0.03, driftAfter: null },
  ]);
  expect(c.limits.every((l) => l.before === l.after)).toBe(true);
  expect(withTargets("# My IPS", { Stocks: 1 })).toBe("# My IPS\n\n## Target allocation\n\n| Asset class | Target | Allowed drift |\n|---|---|---|\n| Stocks | 100% | ±5% |\n");
});

test("saving keeps every version, starting with the one before history, and refuses one that wouldn't parse", async () => {
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), "leafly-policy-")), "investment-policy.md");
  writeFileSync(file, example);
  await expect(savePolicyRevision(db, example.replace("| Stocks | 80% |", "| Stocks | 70% |"), "", file)).rejects.toThrow(/adds up to 90%/);
  await expect(savePolicyRevision(db, example, "", file)).rejects.toThrow(/Nothing changed/);
  expect(await listRevisions(db)).toEqual([]);

  const sixty = withTargets(example, { Stocks: 0.6, Bonds: 0.4 });
  await savePolicyRevision(db, sixty, "Adopt the 60/40 portfolio", file);
  expect(readFileSync(file, "utf8")).toBe(sixty);
  const history = await listRevisions(db);
  expect(history.map((r) => [r.note, r.text === example, r.text === sixty])).toEqual([
    ["Before Leafly kept history", true, false],
    ["Adopt the 60/40 portfolio", false, true],
  ]);
});
