import { and, desc, eq, isNull } from "drizzle-orm";
import { maskDigits } from "./ai-runner/tools";
import { addRule, categorizeAll, categoryNames, CategoryError, loadRules, matches, rulesFile, tidy, type Rule } from "./categories";
import type { Db } from "./db";
import { connections, ruleSuggestions, transactions } from "./db/schema";
import { merchantKey } from "./recurring";

/**
 * Suggested rules: Categorization rules Claude submits from the AI panel's chat (docs/adr/0012);
 * the owner accepts or rejects each one (docs/adr/0002). App code checks each suggestion and
 * stores it, and only the owner's Accept saves a rule.
 */

type Tx = { name: string; merchantName: string | null; category: string | null };

async function envTransactions(db: Db, env: string): Promise<(Tx & { detailed: string | null })[]> {
  return db
    .select({ name: transactions.name, merchantName: transactions.merchantName, category: transactions.category, detailed: transactions.plaidCategoryDetailed })
    .from(transactions)
    .innerJoin(connections, eq(connections.id, transactions.connectionId))
    .where(and(eq(connections.plaidEnv, env), isNull(transactions.removedAt)));
}

/** One line per merchant, most Transactions first, for Claude. Descriptions are masked like the tools'. */
export function merchantSummary(list: (Tx & { detailed: string | null })[], limit = 200): string {
  const groups = new Map<string, { merchant: string; example: string; count: number; categories: Map<string, number>; detailed: Set<string> }>();
  for (const t of list) {
    const key = merchantKey(t.merchantName, t.name);
    const g = groups.get(key) ?? { merchant: t.merchantName ?? "", example: maskDigits(t.name), count: 0, categories: new Map(), detailed: new Set() };
    groups.set(key, g);
    g.count++;
    const c = t.category ?? "Uncategorized";
    g.categories.set(c, (g.categories.get(c) ?? 0) + 1);
    if (t.detailed) g.detailed.add(t.detailed);
  }
  return [...groups.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
    .map((g) => {
      const cats = [...g.categories].map(([c, n]) => `${c} ×${n}`).join(", ");
      return `- merchant "${g.merchant}", description "${g.example}": ${g.count} Transactions; Categories: ${cats}; Plaid detail: ${[...g.detailed].join(", ") || "none"}`;
    })
    .join("\n");
}

const same = (a: Rule, b: Rule) => a.contains.toLowerCase() === b.contains.toLowerCase() && a.category.toLowerCase() === b.category.toLowerCase();

/** What Claude needs to suggest rules: saved rules, Suggested rules so far, Category names and merchants. */
export async function ruleOverview(db: Db, env: string, file = rulesFile()) {
  const [rules, list, past] = await Promise.all([loadRules(file), envTransactions(db, env), db.select().from(ruleSuggestions).where(eq(ruleSuggestions.plaidEnv, env))]);
  const pick = (status: string) => past.filter((s) => s.status === status).map((s) => ({ contains: s.contains, category: s.category }));
  return {
    savedRules: rules,
    suggestedRulesWaiting: pick("pending"),
    suggestedRulesRejected: pick("rejected"),
    categories: await categoryNames(db, rules),
    merchants: merchantSummary(list),
  };
}

/**
 * Stores one Suggested rule from Claude, if it's worth the owner's time: it must change at
 * least one Transaction's Category and not repeat a saved rule or an earlier suggestion.
 * Throws a CategoryError saying why not.
 */
export async function suggestRule(db: Db, env: string, s: { contains: string; category: string; reason: string }, file = rulesFile()): Promise<PendingSuggestion> {
  const [rules, list, past] = await Promise.all([loadRules(file), envTransactions(db, env), db.select().from(ruleSuggestions).where(eq(ruleSuggestions.plaidEnv, env))]);
  const names = await categoryNames(db, rules);
  const contains = tidy(s.contains);
  const typed = tidy(s.category);
  const category = names.find((n) => n.toLowerCase() === typed.toLowerCase()) ?? typed;
  const reason = tidy(s.reason).slice(0, 300);
  if (contains.length < 2 || contains.length > 100) throw new CategoryError("The text to match must be 2 to 100 characters.");
  if (!category || category.length > 60) throw new CategoryError("The Category must be 1 to 60 characters.");
  const rule = { contains, category };
  if (rules.some((r) => same(r, rule))) throw new CategoryError("That rule is already saved.");
  const earlier = past.find((p) => p.status !== "accepted" && same(p, rule));
  if (earlier) throw new CategoryError(earlier.status === "rejected" ? "The owner rejected that rule before; don't suggest it again." : "That rule is already waiting for the owner.");
  const hits = list.filter((t) => matches(t, contains));
  const changing = hits.filter((t) => t.category !== category).length;
  if (changing === 0) throw new CategoryError(hits.length ? `Every Transaction containing "${contains}" is already in ${category}.` : `No Transaction contains "${contains}".`);
  const [row] = await db.insert(ruleSuggestions).values({ plaidEnv: env, ...rule, reason }).returning({ id: ruleSuggestions.id });
  return { id: row.id, ...rule, reason, matching: hits.length, changing };
}

export type PendingSuggestion = { id: number; contains: string; category: string; reason: string; matching: number; changing: number };

/** Suggestions waiting for the owner, newest first, with how many Transactions each would change. */
export async function pendingSuggestions(db: Db, env: string): Promise<PendingSuggestion[]> {
  const rows = await db
    .select()
    .from(ruleSuggestions)
    .where(and(eq(ruleSuggestions.plaidEnv, env), eq(ruleSuggestions.status, "pending")))
    .orderBy(desc(ruleSuggestions.id));
  if (rows.length === 0) return [];
  const list = await envTransactions(db, env);
  return rows.map((r) => {
    const hits = list.filter((t) => matches(t, r.contains));
    return { id: r.id, contains: r.contains, category: r.category, reason: r.reason, matching: hits.length, changing: hits.filter((t) => t.category !== r.category).length };
  });
}

/** The owner's decision. Accepting saves the rule like any other and re-applies the rules. */
export async function decideSuggestion(db: Db, env: string, id: number, accept: boolean, file = rulesFile()): Promise<string> {
  const [s] = await db
    .select()
    .from(ruleSuggestions)
    .where(and(eq(ruleSuggestions.id, id), eq(ruleSuggestions.plaidEnv, env), eq(ruleSuggestions.status, "pending")));
  if (!s) throw new CategoryError("That suggestion was already decided.");
  if (accept) await addRule({ contains: s.contains, category: s.category }, file);
  await db.update(ruleSuggestions).set({ status: accept ? "accepted" : "rejected", decidedAt: new Date() }).where(eq(ruleSuggestions.id, id));
  if (!accept) return `Rejected. Claude won't suggest "${s.contains}" → ${s.category} again.`;
  const changed = (await categorizeAll(db, file)).get(s.category)?.length ?? 0;
  return `Saved the rule. ${changed} Transaction${changed === 1 ? "" : "s"} changed to ${s.category}.`;
}
