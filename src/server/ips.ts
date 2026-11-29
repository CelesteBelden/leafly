import { readFile } from "node:fs/promises";
import path from "node:path";
import { ASSET_CLASSES, type AssetClass } from "./asset-classes";
import { dataDir } from "./paths";
import type { Portfolio } from "./portfolio";

/**
 * The Investment Policy Statement: the owner's own Markdown file, data/investment-policy.md
 * (docs/adr/0007), started from data/investment-policy.md.example. Leafly reads its Target
 * allocation table:
 *
 *   ## Target allocation
 *   | Asset class | Target | Allowed drift |
 *   |---|---|---|
 *   | Stocks | 80% | ±5% |
 */

export const ipsFile = () => path.join(dataDir(), "investment-policy.md");

/** A problem with the IPS file, shown to the owner as-is. */
export class IpsError extends Error {}

export type Target = { assetClass: AssetClass; target: number; allowedDrift: number };
/** Fractions: 0.002 for an Expense ratio of 0.20%. Null where the IPS sets no limit. */
export type Limits = { maxExpenseRatio: number | null; maxSecurity: number | null; maxSector: number | null };
export type Ips = { text: string; targets: Target[]; limits: Limits };

const percent = (s: string) => {
  const m = s.replace(/[±+\s]/g, "").match(/^(\d+(?:\.\d+)?)%?$/);
  return m ? Number(m[1]) / 100 : null;
};

/** The body rows of the table under a "## heading", or null if there's no such section. */
function sectionTable(markdown: string, heading: string): string[][] | null {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((l) => l.trim().toLowerCase() === `## ${heading.toLowerCase()}`);
  if (start < 0) return null;
  const rows = [];
  for (const raw of lines.slice(start + 1)) {
    const line = raw.trim();
    if (line.startsWith("#")) break;
    if (line.startsWith("|")) rows.push(line.split("|").slice(1, -1).map((c) => c.trim()));
  }
  // The first row is the header and the second the |---| separator.
  return rows.slice(2);
}

const LIMITS: Record<string, keyof Limits> = {
  "highest expense ratio": "maxExpenseRatio",
  "largest single security": "maxSecurity",
  "largest sector": "maxSector",
};

/** Reads the optional "## Limits" table. Throws IpsError, naming the problem. */
export function parseLimits(markdown: string): Limits {
  const limits: Limits = { maxExpenseRatio: null, maxSecurity: null, maxSector: null };
  for (const [name = "", value = ""] of sectionTable(markdown, "Limits") ?? []) {
    const key = LIMITS[name.toLowerCase()];
    if (!key) throw new IpsError(`"${name}" in the IPS's Limits isn't one Leafly checks: use Highest Expense ratio, Largest single Security or Largest sector.`);
    const v = percent(value);
    if (v === null) throw new IpsError(`${name} in the IPS's Limits should be a percentage, such as 10%.`);
    limits[key] = v;
  }
  return limits;
}

/** Reads the Target allocation table from the IPS's Markdown. Throws IpsError, naming the problem. */
export function parseTargets(markdown: string): Target[] {
  const body = sectionTable(markdown, "Target allocation");
  if (!body) throw new IpsError('The IPS needs a "## Target allocation" section with a table.');
  if (body.length === 0) throw new IpsError("The IPS's Target allocation table has no rows.");
  const targets: Target[] = body.map(([name = "", target = "", drift = ""]) => {
    const assetClass = ASSET_CLASSES.find((c) => c.toLowerCase() === name.toLowerCase());
    if (!assetClass) throw new IpsError(`"${name}" in the IPS isn't an Asset class Leafly knows: use ${ASSET_CLASSES.join(", ")}.`);
    const t = percent(target);
    const d = percent(drift);
    if (t === null) throw new IpsError(`The Target for ${assetClass} in the IPS should be a percentage, such as 80%.`);
    if (d === null) throw new IpsError(`The Allowed drift for ${assetClass} in the IPS should be a percentage, such as ±5%.`);
    return { assetClass, target: t, allowedDrift: d };
  });
  if (new Set(targets.map((t) => t.assetClass)).size !== targets.length) throw new IpsError("The IPS lists an Asset class twice in its Target allocation.");
  const sum = targets.reduce((s, t) => s + t.target, 0);
  if (Math.abs(sum - 1) > 0.005) throw new IpsError(`The IPS's Target allocation adds up to ${Math.round(sum * 1000) / 10}%, not 100%.`);
  return targets;
}

/** The IPS, or null when there's no file yet. A malformed one throws IpsError. */
export async function loadIps(file = ipsFile()): Promise<Ips | null> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
  return { text, targets: parseTargets(text), limits: parseLimits(text) };
}

export type DriftRow = {
  assetClass: AssetClass;
  value: number;
  /** Share of the Portfolio that's split into Asset classes (Funds not yet split are left out). */
  current: number;
  /** 0 for an Asset class the IPS leaves out. */
  target: number;
  allowedDrift: number | null;
  /** Current minus Target. */
  drift: number;
  outside: boolean;
};

/**
 * Drift per Asset class: the current Asset allocation against the Target allocation. Measured
 * over the part of the Portfolio that's split, since a Fund not yet split can't be placed.
 */
export function drift(p: Portfolio, targets: Target[]): DriftRow[] {
  const placed = p.total - p.unsplitValue;
  return p.classes.map((c) => {
    const t = targets.find((x) => x.assetClass === c.assetClass);
    const current = placed > 0 ? c.value / placed : 0;
    const d = current - (t?.target ?? 0);
    // An Asset class the IPS leaves out has a Target of 0, so any of it is outside the policy.
    const outside = t ? Math.abs(d) > t.allowedDrift + 1e-9 : c.value > 0;
    return { assetClass: c.assetClass, value: c.value, current, target: t?.target ?? 0, allowedDrift: t?.allowedDrift ?? null, drift: d, outside };
  });
}
