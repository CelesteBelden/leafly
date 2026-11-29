import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { drift, loadIps, parseLimits, parseTargets } from "./ips";
import { groupPortfolio } from "./portfolio";

const example = readFileSync(path.join(process.cwd(), "data", "investment-policy.md.example"), "utf8");
const table = (rows: string) => `## Target allocation\n\n| Asset class | Target | Allowed drift |\n|---|---|---|\n${rows}\n\n## Rules\n- x`;

test("the example IPS in the repo parses", () => {
  expect(parseTargets(example)).toEqual([
    { assetClass: "Stocks", target: 0.8, allowedDrift: 0.05 },
    { assetClass: "Bonds", target: 0.15, allowedDrift: 0.05 },
    { assetClass: "Cash", target: 0.05, allowedDrift: 0.03 },
  ]);
});

test("a malformed Target allocation names its problem", () => {
  expect(() => parseTargets("# IPS")).toThrow(/needs a "## Target allocation" section/);
  expect(() => parseTargets(table("| Gold | 100% | ±5% |"))).toThrow(/"Gold" in the IPS isn't an Asset class/);
  expect(() => parseTargets(table("| Stocks | lots | ±5% |"))).toThrow(/Target for Stocks/);
  expect(() => parseTargets(table("| Stocks | 70% | ±5% |"))).toThrow(/adds up to 70%/);
  expect(() => parseTargets(table("| Stocks | 50% | ±5% |\n| stocks | 50% | ±5% |"))).toThrow(/twice/);
});

test("a missing IPS file is null, not an error", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "leafly-ips-"));
  expect(await loadIps(path.join(dir, "investment-policy.md"))).toBeNull();
  writeFileSync(path.join(dir, "investment-policy.md"), example);
  expect((await loadIps(path.join(dir, "investment-policy.md")))?.targets).toHaveLength(3);
});

test("Drift is measured over the split part of the Portfolio, against the Target allocation", () => {
  const h = (securityId: string, type: string, value: number) => ({
    accountId: "a", account: "401k", institution: "F", securityId, ticker: null, name: securityId, type, quantity: 1, price: value, value, sector: null, isCashEquivalent: null,
  });
  const p = groupPortfolio([h("s", "equity", 700), h("b", "fixed income", 200), h("c", "cryptocurrency", 100), h("fund", "etf", 5000)], new Map());
  const rows = drift(p, parseTargets(example));
  const row = (c: string) => rows.find((r) => r.assetClass === c)!;
  expect(row("Stocks")).toMatchObject({ current: 0.7, target: 0.8, outside: true });
  expect(row("Stocks").drift).toBeCloseTo(-0.1);
  expect(row("Bonds")).toMatchObject({ current: 0.2, outside: false });
  expect(row("Cash")).toMatchObject({ current: 0, target: 0.05, outside: true });
  expect(row("Crypto")).toMatchObject({ target: 0, allowedDrift: null, outside: true });
  expect(row("Real estate").outside).toBe(false);
});

test("the IPS's Limits table is optional, and each limit must be one Leafly checks", () => {
  expect(parseLimits(example)).toEqual({ maxExpenseRatio: 0.002, maxSecurity: 0.1, maxSector: 0.25 });
  expect(parseLimits("# IPS")).toEqual({ maxExpenseRatio: null, maxSecurity: null, maxSector: null });
  const limits = (rows: string) => `## Limits\n\n| Limit | Value |\n|---|---|\n${rows}`;
  expect(() => parseLimits(limits("| Most coffee | 3% |"))).toThrow(/isn't one Leafly checks/);
  expect(() => parseLimits(limits("| Largest sector | a lot |"))).toThrow(/should be a percentage/);
});
