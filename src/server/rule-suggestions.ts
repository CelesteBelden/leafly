import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { AiRunner } from "./ai-runner";
import { maskDigits } from "./ai-runner/tools";
import { addRule, categorizeAll, categoryNames, CategoryError, loadRules, matches, rulesFile, tidy, type Rule } from "./categories";
import type { Db } from "./db";
import { connections, ruleSuggestions, transactions } from "./db/schema";
import { merchantKey } from "./recurring";

/**
 * Claude suggests Categorization rules from Transaction history; the owner accepts or rejects
 * each one (docs/adr/0002). Claude only returns suggestions as data: this module checks them
 * and stores them, and only the owner's Accept saves a rule.
 */

const SuggestionsSchema = z.object({
  suggestions: z
    .array(
      z.object({
        contains: z.string().describe("Text in the merchant name or description, matched ignoring case"),
        category: z.string().describe("The Category those Transactions should get"),
        reason: z.string().describe("One sentence for the owner: why this rule helps"),
      }),
    )
    .max(10),
});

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

// One suggestion run at a time.
const g = globalThis as typeof globalThis & { __leaflySuggesting?: Promise<number> };

/** Asks Claude for Categorization rules and stores the ones worth the owner's time. Returns how many. */
export function suggestRules(db: Db, env: string, runner: AiRunner, file = rulesFile()): Promise<number> {
  g.__leaflySuggesting ??= (async () => {
    const [rules, list, past] = await Promise.all([
      loadRules(file),
      envTransactions(db, env),
      db.select().from(ruleSuggestions).where(eq(ruleSuggestions.plaidEnv, env)),
    ]);
    if (list.length === 0) throw new CategoryError("There are no Transactions to learn from yet.");
    const names = await categoryNames(db, rules);
    const rejected = past.filter((s) => s.status === "rejected");
    const { data } = await runner.run({
      prompt: `Suggest Categorization rules for the owner's Transactions. A rule gives every Transaction whose merchant name or description contains a piece of text (ignoring case) a Category, and the newest matching rule wins.

Suggest a rule only where it fixes something: a merchant in a Category that's wrong or too general, or one merchant's Transactions split across Categories. Pick "contains" text that appears in that merchant's name or description and won't catch unrelated merchants. Prefer these existing Category names: ${names.join(", ")}.

Rules already saved:
${rules.map((r) => `- "${r.contains}" → ${r.category}`).join("\n") || "none"}

Suggestions the owner rejected, so don't suggest them again:
${rejected.map((r) => `- "${r.contains}" → ${r.category}`).join("\n") || "none"}

The owner's merchants:
${merchantSummary(list)}

Return at most 8 suggestions, each with a one-sentence reason written for the owner. Return an empty list if nothing needs a rule. You don't need the leafly tools: everything is above.`,
      schema: z.toJSONSchema(SuggestionsSchema, { target: "draft-07" }), // the CLI validates draft-07
    });
    const parsed = SuggestionsSchema.safeParse(data);
    if (!parsed.success) throw new CategoryError("Claude's suggestions didn't come back in the right shape. Try again.");

    const taken: Rule[] = [...rules, ...past.filter((s) => s.status !== "accepted")];
    const keep: (Rule & { reason: string })[] = [];
    for (const s of parsed.data.suggestions) {
      const contains = tidy(s.contains);
      const typed = tidy(s.category);
      const category = names.find((n) => n.toLowerCase() === typed.toLowerCase()) ?? typed;
      const rule = { contains, category };
      // Worth showing only if it would change at least one Transaction's Category.
      const useful = contains.length >= 2 && contains.length <= 100 && category && category.length <= 60 && list.some((t) => matches(t, contains) && t.category !== category);
      if (useful && ![...taken, ...keep].some((r) => same(r, rule))) keep.push({ ...rule, reason: tidy(s.reason).slice(0, 300) });
    }
    if (keep.length) await db.insert(ruleSuggestions).values(keep.map((k) => ({ plaidEnv: env, ...k })));
    return keep.length;
  })().finally(() => (g.__leaflySuggesting = undefined));
  return g.__leaflySuggesting;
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
