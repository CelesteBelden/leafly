import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { asc } from "drizzle-orm";
import { ASSET_CLASSES, type Allocation } from "./asset-classes";
import type { Db } from "./db";
import { policyRevisions } from "./db/schema";
import { ipsFile, IpsError, parseLimits, parseTargets, type Limits, type Target } from "./ips";

/**
 * Policy revisions (GLOSSARY.md): the owner changes the IPS in the app, sees a before-and-after
 * comparison, and saves with the PIN. Every version is kept. Only app code writes the IPS
 * (docs/adr/0002).
 */

export type DiffLine = { kind: "same" | "added" | "removed"; text: string };

/** A line-by-line diff (longest common subsequence). Fine for a page-long IPS. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);
  const lcs = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push({ kind: "same", text: a[i++] });
      j++;
    } else if (i < a.length && (j === b.length || lcs[i + 1][j] >= lcs[i][j + 1])) out.push({ kind: "removed", text: a[i++] });
    else out.push({ kind: "added", text: b[j++] });
  }
  return out;
}

export type Comparison = {
  targets: { assetClass: string; before: number | null; after: number | null; driftBefore: number | null; driftAfter: number | null }[];
  limits: { name: string; before: number | null; after: number | null }[];
  lines: DiffLine[];
};

/** Compares two versions of the IPS. Throws IpsError if the new one wouldn't parse. */
export function compare(before: string | null, after: string): Comparison {
  const next = { targets: parseTargets(after), limits: parseLimits(after) };
  let prev: { targets: Target[]; limits: Limits } | null = null;
  try {
    prev = before === null ? null : { targets: parseTargets(before), limits: parseLimits(before) };
  } catch {
    // The old version was malformed; show it as having no figures.
  }
  const t = (list: Target[] | undefined, c: string) => list?.find((x) => x.assetClass === c);
  const targets = ASSET_CLASSES.map((c) => ({
    assetClass: c,
    before: t(prev?.targets, c)?.target ?? null,
    after: t(next.targets, c)?.target ?? null,
    driftBefore: t(prev?.targets, c)?.allowedDrift ?? null,
    driftAfter: t(next.targets, c)?.allowedDrift ?? null,
  })).filter((r) => r.before !== null || r.after !== null);
  const names: [keyof Limits, string][] = [["maxExpenseRatio", "Highest Expense ratio"], ["maxSecurity", "Largest single Security"], ["maxSector", "Largest sector"]];
  const limits = names.map(([k, name]) => ({ name, before: prev?.limits[k] ?? null, after: next.limits[k] })).filter((r) => r.before !== null || r.after !== null);
  return { targets, limits, lines: diffLines(before ?? "", after) };
}

const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;

/** The IPS with its Target allocation table replaced by a Strategy's, keeping each Asset class's allowed drift. */
export function withTargets(text: string, allocation: Allocation): string {
  let drifts = new Map<string, number>();
  try {
    drifts = new Map(parseTargets(text).map((t) => [t.assetClass, t.allowedDrift]));
  } catch {
    // No usable table yet: ±5% for every Asset class.
  }
  const rows = ASSET_CLASSES.filter((c) => allocation[c]).map((c) => `| ${c} | ${pct(allocation[c]!)} | ±${pct(drifts.get(c) ?? 0.05)} |`);
  const table = ["## Target allocation", "", "| Asset class | Target | Allowed drift |", "|---|---|---|", ...rows].join("\n");
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l.trim().toLowerCase() === "## target allocation");
  if (start < 0) return `${text.trimEnd()}\n\n${table}\n`;
  let end = lines.findIndex((l, i) => i > start && l.trim().startsWith("#"));
  if (end < 0) end = lines.length;
  return [...lines.slice(0, start), table, "", ...lines.slice(end)].join("\n");
}

export async function readIpsText(file = ipsFile()): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

/** Saves a Policy revision (the caller checks the PIN first): validates it, keeps history, writes the file. */
export async function savePolicyRevision(db: Db, text: string, note: string, file = ipsFile()): Promise<void> {
  if (text.length > 50_000) throw new IpsError("The IPS is too long to save (50,000 characters at most).");
  compare(null, text); // throws IpsError if it wouldn't parse
  const before = await readIpsText(file);
  if (before === text) throw new IpsError("Nothing changed.");
  // The first revision keeps the version that was there before Leafly kept history.
  if (before !== null && (await db.select({ id: policyRevisions.id }).from(policyRevisions).limit(1)).length === 0) {
    await db.insert(policyRevisions).values({ text: before, note: "Before Leafly kept history" });
  }
  await db.insert(policyRevisions).values({ text, note: note.trim().slice(0, 300) || "Policy revision" });
  // Write a temporary file first, so a crash can't leave the IPS half-written.
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, text, "utf8");
  await rename(`${file}.tmp`, file);
}

export async function listRevisions(db: Db) {
  return db.select().from(policyRevisions).orderBy(asc(policyRevisions.id));
}
