import { readFile, rename, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { eq, inArray, isNotNull } from "drizzle-orm";
import type { Db } from "./db";
import { transactions } from "./db/schema";
import { dataDir } from "./paths";

/**
 * Categories and Categorization rules (docs/plan.md, "Categories"). Rules are personal, so
 * they live in data/categorization-rules.json (docs/adr/0007); the repo has an example.
 */

/** A Categorization rule: every Transaction whose merchant name or description contains `contains` (ignoring case) gets `category`. */
export type Rule = { contains: string; category: string };

/** A problem to show the owner as-is. */
export class CategoryError extends Error {}

/** Plaid's primary categories, as labels: the Categories every Transaction starts from. */
export const PLAID_CATEGORIES = [
  "INCOME", "TRANSFER_IN", "TRANSFER_OUT", "LOAN_PAYMENTS", "BANK_FEES", "ENTERTAINMENT",
  "FOOD_AND_DRINK", "GENERAL_MERCHANDISE", "HOME_IMPROVEMENT", "MEDICAL", "PERSONAL_CARE",
  "GENERAL_SERVICES", "GOVERNMENT_AND_NON_PROFIT", "TRANSPORTATION", "TRAVEL", "RENT_AND_UTILITIES",
].map((c) => categoryLabel(c)!);

/** Plaid's FOOD_AND_DRINK as "Food and drink". Matches the backfill in drizzle/0007. */
export function categoryLabel(plaidPrimary: string | null): string | null {
  if (!plaidPrimary) return null;
  const s = plaidPrimary.toLowerCase().replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export const rulesFile = () => path.join(dataDir(), "categorization-rules.json");

/** Reads the rules file; a missing file means no rules. A malformed one throws, naming the problem. */
export async function loadRules(file = rulesFile()): Promise<Rule[]> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
  const bad = (why: string) => new CategoryError(`${path.basename(file)} ${why}. Fix it in data/ (see data/categorization-rules.json.example).`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw bad("isn't valid JSON");
  }
  const rules = (parsed as { rules?: unknown })?.rules;
  if (!Array.isArray(rules)) throw bad('needs a "rules" list');
  rules.forEach((r, i) => {
    if (typeof r?.contains !== "string" || !r.contains.trim() || typeof r?.category !== "string" || !r.category.trim()) {
      throw bad(`has a rule (number ${i + 1}) without "contains" and "category" text`);
    }
  });
  return rules.map((r: Rule) => ({ contains: r.contains, category: r.category }));
}

/** Appends a rule. Writes a temporary file first, so a crash can't leave the rules half-written. */
export async function addRule(rule: Rule, file = rulesFile()): Promise<void> {
  const rules = [...(await loadRules(file)), rule];
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await writeFile(tmp, JSON.stringify({ rules }, null, 2) + "\n", "utf8");
  await rename(tmp, file);
}

type Categorizable = { name: string; merchantName: string | null };
export const matches = (t: Categorizable, contains: string) => {
  const needle = contains.toLowerCase();
  return t.name.toLowerCase().includes(needle) || !!t.merchantName?.toLowerCase().includes(needle);
};

/** The newest matching rule's Category, if any. */
export function ruleCategory(t: Categorizable, rules: Rule[]): string | undefined {
  for (let i = rules.length - 1; i >= 0; i--) if (matches(t, rules[i].contains)) return rules[i].category;
}

/**
 * Recomputes every Transaction's Category: its own override, else the override on the
 * Pending transaction it replaced, else the newest matching rule, else Plaid's category.
 */
export async function applyCategories(db: Db, rules: Rule[]): Promise<Map<string | null, string[]>> {
  const rows = await db
    .select({
      id: transactions.id,
      name: transactions.name,
      merchantName: transactions.merchantName,
      plaid: transactions.plaidCategoryPrimary,
      override: transactions.categoryOverride,
      pendingId: transactions.pendingTransactionId,
      category: transactions.category,
    })
    .from(transactions);
  const overrides = new Map(rows.filter((r) => r.override).map((r) => [r.id, r.override!]));
  const changes = new Map<string | null, string[]>();
  for (const r of rows) {
    const next =
      r.override ?? (r.pendingId ? overrides.get(r.pendingId) : undefined) ?? ruleCategory(r, rules) ?? categoryLabel(r.plaid);
    if (next !== r.category) changes.set(next, [...(changes.get(next) ?? []), r.id]);
  }
  await db.transaction(async (tx) => {
    for (const [category, ids] of changes) {
      for (let i = 0; i < ids.length; i += 1000) {
        await tx.update(transactions).set({ category }).where(inArray(transactions.id, ids.slice(i, i + 1000)));
      }
    }
  });
  return changes;
}

/** Loads the rules file and re-applies it. Returns the changed Transaction ids by new Category. */
export async function categorizeAll(db: Db, file = rulesFile()) {
  return applyCategories(db, await loadRules(file));
}

/** Every Category name in use or on offer: Plaid's, the owner's rules', and any on a Transaction. */
export async function categoryNames(db: Db, rules: Rule[]): Promise<string[]> {
  const used = await db.selectDistinct({ c: transactions.category }).from(transactions).where(isNotNull(transactions.category));
  const names = new Set([...PLAID_CATEGORIES, ...rules.map((r) => r.category), ...used.map((u) => u.c!)]);
  return [...names].sort((a, b) => a.localeCompare(b));
}

export const tidy = (s: string) => s.trim().replace(/\s+/g, " ");

/**
 * The owner re-categorises one Transaction. With `contains`, it's saved as a rule instead,
 * which must match this Transaction, and re-applied to every Transaction.
 * A name that differs only in case from an existing Category uses the existing spelling.
 */
export async function changeCategory(
  db: Db,
  input: { id: string; category: string; contains?: string },
  file = rulesFile(),
): Promise<string> {
  const [t] = await db
    .select({ name: transactions.name, merchantName: transactions.merchantName, pendingId: transactions.pendingTransactionId })
    .from(transactions)
    .where(eq(transactions.id, input.id));
  if (!t) throw new CategoryError("That Transaction doesn't exist.");
  const typed = tidy(input.category);
  if (!typed) throw new CategoryError("Enter a Category.");
  if (typed.length > 60) throw new CategoryError("Keep the Category under 60 characters.");
  const rules = await loadRules(file);
  const category = (await categoryNames(db, rules)).find((n) => n.toLowerCase() === typed.toLowerCase()) ?? typed;

  if (input.contains === undefined) {
    await db.update(transactions).set({ categoryOverride: category }).where(eq(transactions.id, input.id));
    await applyCategories(db, rules);
    return `Changed to ${category}.`;
  }
  const contains = tidy(input.contains);
  if (contains.length < 2) throw new CategoryError("Enter at least 2 characters for the rule to match.");
  if (!matches(t, contains)) throw new CategoryError(`"${contains}" doesn't appear in this Transaction, so the rule wouldn't change it.`);
  await addRule({ contains, category }, file);
  // The rule is the owner's newest decision, so this Transaction follows it, even if it
  // inherited an override from the Pending transaction it replaced.
  await db
    .update(transactions)
    .set({ categoryOverride: null })
    .where(inArray(transactions.id, [input.id, ...(t.pendingId ? [t.pendingId] : [])]));
  const changed = (await applyCategories(db, [...rules, { contains, category }])).get(category)?.length ?? 0;
  return `Saved the rule. ${changed} Transaction${changed === 1 ? "" : "s"} changed to ${category}.`;
}
