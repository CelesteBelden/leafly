import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { openDb, type Db } from "./db";
import { ipsFile, loadIps } from "./ips";
import {
  acceptPolicySuggestion,
  buildInitialIps,
  compare,
  diffLines,
  listRevisions,
  pendingPolicySuggestion,
  rejectPolicySuggestion,
  savePolicyRevision,
  suggestPolicy,
  withTargets,
  type InitialIps,
} from "./policy";

const answers: InitialIps = {
  goals: ["401(k): retirement", "## HSA: health costs"],
  timeHorizon: "About 30 years for the 401(k)",
  riskTolerance: "Not sure yet: starting moderate",
  targets: [
    { assetClass: "Stocks", targetPercent: 70, allowedDriftPercent: 5 },
    { assetClass: "Bonds", targetPercent: 25, allowedDriftPercent: 5 },
    { assetClass: "Cash", targetPercent: 5, allowedDriftPercent: 3 },
  ],
  limits: { highestExpenseRatioPercent: 0.2 },
  rules: ["Rebalance once a year"],
  exclusions: [],
};

test("onboarding answers become an IPS Leafly can parse, and bad figures are refused", () => {
  const text = buildInitialIps(answers, new Date("2026-11-29T12:00:00"));
  expect(compare(null, text).targets.map((t) => [t.assetClass, t.after])).toEqual([["Stocks", 0.7], ["Bonds", 0.25], ["Cash", 0.05]]);
  expect(compare(null, text).limits).toEqual([{ name: "Highest Expense ratio", before: null, after: 0.002 }]);
  // A bullet can't start a new section.
  expect(text).toContain("- HSA: health costs");
  expect(text).toContain("## Exclusions\n\n- None yet.");
  expect(() => buildInitialIps({ ...answers, targets: [{ assetClass: "Stocks", targetPercent: 90, allowedDriftPercent: 5 }] })).toThrow(/adds up to 90%/);
});

test("a Suggested Policy revision changes the IPS only when accepted, and never over a newer change", async () => {
  const { db, close } = await openDb();
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), "leafly-ips-")), "investment-policy.md");
  const first = buildInitialIps(answers);
  await expect(suggestPolicy(db, { kind: "revision", text: first, note: "" }, file)).rejects.toThrow(/no IPS yet/);

  const a = await suggestPolicy(db, { kind: "initial", text: first, note: "Your first IPS." }, file);
  // A newer suggestion replaces the one still waiting.
  const b = await suggestPolicy(db, { kind: "initial", text: first.replace("Rebalance once a year", "Rebalance twice a year"), note: "Twice a year." }, file);
  expect(await pendingPolicySuggestion(db, file)).toMatchObject({ id: b, kind: "initial", stale: false });
  await expect(acceptPolicySuggestion(db, a, file)).rejects.toThrow(/already decided/);
  await expect(loadIps(file)).resolves.toBeNull();

  await acceptPolicySuggestion(db, b, file);
  expect((await loadIps(file))!.text).toContain("Rebalance twice a year");
  expect((await listRevisions(db)).at(-1)!.note).toMatch(/^First IPS, worked out with Claude: Twice a year/);
  expect(await pendingPolicySuggestion(db, file)).toBeNull();
  await expect(suggestPolicy(db, { kind: "initial", text: first, note: "" }, file)).rejects.toThrow(/already has an IPS/);

  const current = (await loadIps(file))!.text;
  const r = await suggestPolicy(db, { kind: "revision", text: current.replace("| Stocks | 70% |", "| Stocks | 65% |").replace("| Bonds | 25% |", "| Bonds | 30% |"), note: "More Bonds." }, file);
  expect((await pendingPolicySuggestion(db, file))!.comparison.targets.find((t) => t.assetClass === "Stocks")).toMatchObject({ before: 0.7, after: 0.65 });
  // The owner edits the IPS themselves before deciding: the suggestion is out of date.
  await savePolicyRevision(db, current.replace("Rebalance twice a year", "Rebalance quarterly"), "My own change", file);
  expect(await pendingPolicySuggestion(db, file)).toMatchObject({ id: r, stale: true });
  await expect(acceptPolicySuggestion(db, r, file)).rejects.toThrow(/changed after Claude drafted this/);
  await rejectPolicySuggestion(db, r);
  expect(await pendingPolicySuggestion(db, file)).toBeNull();
  expect(ipsFile()).not.toBe(file);
  await close();
});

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
