import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { and, asc, desc, eq } from "drizzle-orm";
import { ASSET_CLASSES, type Allocation } from "./asset-classes";
import type { Db } from "./db";
import { policyRevisions, policySuggestions } from "./db/schema";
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

/** The owner's choices from IPS onboarding in the AI panel, which Leafly turns into the IPS's Markdown. */
export type InitialIps = {
  goals: string[];
  timeHorizon: string;
  riskTolerance: string;
  targets: { assetClass: string; targetPercent: number; allowedDriftPercent: number }[];
  limits?: { highestExpenseRatioPercent?: number; largestSingleSecurityPercent?: number; largestSectorPercent?: number };
  rules: string[];
  exclusions: string[];
};

/** One bullet's text: a single line that can't start a heading or a table row. */
const bullet = (s: string) => s.replace(/\s+/g, " ").replace(/^[\s#>|*-]+/, "").trim().slice(0, 300);
const bullets = (list: string[], none: string) => {
  const kept = list.map(bullet).filter(Boolean).slice(0, 20);
  return (kept.length ? kept : [none]).map((s) => `- ${s}`).join("\n");
};
const percentText = (n: number) => `${Math.round(n * 100) / 100}%`;

/** The first IPS, in the layout Leafly parses. Throws IpsError if its figures don't add up. */
export function buildInitialIps(i: InitialIps, now = new Date()): string {
  const limits = [
    ["Highest Expense ratio", i.limits?.highestExpenseRatioPercent],
    ["Largest single Security", i.limits?.largestSingleSecurityPercent],
    ["Largest sector", i.limits?.largestSectorPercent],
  ].filter((l): l is [string, number] => typeof l[1] === "number");
  const text = [
    "# Investment Policy Statement",
    "",
    `Worked out with Claude in Leafly on ${now.toLocaleDateString("en-US", { dateStyle: "long" })}. These are the owner's own choices, not advice, and they're expected to change through Policy revisions.`,
    "",
    "## Goals",
    "",
    bullets(i.goals, "Not decided yet."),
    "",
    "## Time horizon",
    "",
    bullets([i.timeHorizon], "Not decided yet."),
    "",
    "## Risk tolerance",
    "",
    bullets([i.riskTolerance], "Not decided yet."),
    "",
    "## Target allocation",
    "",
    "| Asset class | Target | Allowed drift |",
    "|---|---|---|",
    ...i.targets.map((t) => `| ${bullet(t.assetClass)} | ${percentText(t.targetPercent)} | ±${percentText(t.allowedDriftPercent)} |`),
    "",
    ...(limits.length ? ["## Limits", "", "Leafly checks the Portfolio against these.", "", "| Limit | Value |", "|---|---|", ...limits.map(([n, v]) => `| ${n} | ${percentText(v)} |`), ""] : []),
    "## Rules",
    "",
    bullets(i.rules, "None yet."),
    "",
    "## Exclusions",
    "",
    bullets(i.exclusions, "None yet."),
    "",
  ].join("\n");
  compare(null, text); // throws IpsError naming the problem
  return text;
}

/**
 * Stores a Suggested Policy revision from Claude (docs/adr/0013), replacing any earlier one
 * still waiting. "initial" only while there's no IPS, "revision" only once there is one.
 * Throws IpsError, worded for Claude to fix.
 */
export async function suggestPolicy(db: Db, s: { kind: "initial" | "revision"; text: string; note: string }, file = ipsFile()): Promise<number> {
  const current = await readIpsText(file);
  if (s.kind === "initial" && current !== null) throw new IpsError("The owner already has an IPS, so suggest a revision of it instead.");
  if (s.kind === "revision" && current === null) throw new IpsError("The owner has no IPS yet, so draft the first one with draft_initial_ips.");
  if (s.text.length > 50_000) throw new IpsError("The IPS is too long (50,000 characters at most).");
  compare(null, s.text);
  if (s.text === current) throw new IpsError("That's the same as the current IPS.");
  return db.transaction(async (tx) => {
    await tx.update(policySuggestions).set({ status: "superseded", decidedAt: new Date() }).where(eq(policySuggestions.status, "pending"));
    const [row] = await tx
      .insert(policySuggestions)
      .values({ kind: s.kind, text: s.text, note: s.note.trim().slice(0, 2000) || "Suggested by Claude.", baseText: current })
      .returning({ id: policySuggestions.id });
    return row.id;
  });
}

export type PendingPolicySuggestion = {
  id: number;
  kind: string;
  note: string;
  createdAt: Date;
  /** The IPS has changed since Claude drafted it, so it can't be saved over that change. */
  stale: boolean;
  comparison: Comparison;
};

/** The Suggested Policy revision waiting for the owner, if any, compared with the current IPS. */
export async function pendingPolicySuggestion(db: Db, file = ipsFile()): Promise<PendingPolicySuggestion | null> {
  const [s] = await db.select().from(policySuggestions).where(eq(policySuggestions.status, "pending")).orderBy(desc(policySuggestions.id)).limit(1);
  if (!s) return null;
  const current = await readIpsText(file);
  return { id: s.id, kind: s.kind, note: s.note, createdAt: s.createdAt, stale: s.baseText !== current, comparison: compare(current, s.text) };
}

async function pendingById(db: Db, id: number) {
  const [s] = await db.select().from(policySuggestions).where(and(eq(policySuggestions.id, id), eq(policySuggestions.status, "pending")));
  if (!s) throw new IpsError("That suggestion was already decided.");
  return s;
}

/** Saves a Suggested Policy revision as the IPS (the caller checks the PIN first). */
export async function acceptPolicySuggestion(db: Db, id: number, file = ipsFile()): Promise<void> {
  const s = await pendingById(db, id);
  if (s.baseText !== (await readIpsText(file))) {
    throw new IpsError("Your IPS changed after Claude drafted this, so saving it would undo that change. Reject it and ask Claude for a fresh one.");
  }
  await savePolicyRevision(db, s.text, `${s.kind === "initial" ? "First IPS" : "Suggested revision"}, worked out with Claude: ${s.note}`, file);
  await db.update(policySuggestions).set({ status: "accepted", decidedAt: new Date() }).where(eq(policySuggestions.id, id));
}

export async function rejectPolicySuggestion(db: Db, id: number): Promise<void> {
  await pendingById(db, id);
  await db.update(policySuggestions).set({ status: "rejected", decidedAt: new Date() }).where(eq(policySuggestions.id, id));
}
