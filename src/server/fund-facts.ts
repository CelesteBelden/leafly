import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { AiRunner } from "./ai-runner";
import type { Db } from "./db";
import { connections, fundFacts, holdings, securities } from "./db/schema";
import { ASSET_CLASSES, type Allocation, type AssetClass } from "./portfolio";

/**
 * Each Fund's Look-through allocation and Expense ratio (docs/adr/0008). Claude looks them up
 * on the public web (docs/adr/0010) and the owner confirms or edits them; only confirmed
 * allocations split a Fund on the Investments tab.
 */

/** Plain keys for the JSON Schema Claude fills. */
const KEYS: Record<AssetClass, string> = { Stocks: "stocks", Bonds: "bonds", Cash: "cash", "Real estate": "realEstate", Crypto: "crypto", Other: "other" };

const LookupSchema = z.object({
  funds: z.array(
    z.object({
      id: z.number().int().describe("The Fund's number in the list"),
      allocation: z
        .object(Object.fromEntries(ASSET_CLASSES.map((c) => [KEYS[c], z.number().min(0).max(100)])) as Record<string, z.ZodNumber>)
        .nullable()
        .describe("Percent of the Fund in each Asset class, adding up to 100; null if you couldn't find it"),
      expenseRatio: z.number().min(0).max(5).nullable().describe("The yearly Expense ratio as a percent, such as 0.03; null if not found"),
      broadIndex: z.boolean().describe("True if the Fund tracks a broad market index, such as a total-market or S&P 500 index"),
      asOf: z.string().nullable().describe("Only the date the source gives for these figures, such as 2026-09-30; null if none"),
      sources: z.array(z.string()).describe("URLs of the pages the figures came from"),
      note: z.string().describe("One sentence for the owner, such as what the Fund is or what you couldn't find"),
    }),
  ),
});

/** Percentages per Asset class as an Allocation; null unless they add up to 100 (give or take 1). */
export function toAllocation(percents: Partial<Record<AssetClass, number>>): Allocation | null {
  const entries = ASSET_CLASSES.map((c) => [c, percents[c] ?? 0] as const);
  if (entries.some(([, v]) => !Number.isFinite(v) || v < 0)) return null;
  const sum = entries.reduce((t, [, v]) => t + v, 0);
  if (Math.abs(sum - 100) > 1) return null;
  return Object.fromEntries(entries.filter(([, v]) => v > 0).map(([c, v]) => [c, v / sum]));
}

export type Fund = {
  securityId: string;
  ticker: string | null;
  name: string | null;
  type: string | null;
  value: number;
  facts: typeof fundFacts.$inferSelect | null;
};

/** Every Fund held in one Plaid environment, largest first, with its facts. */
export async function listFunds(db: Db, env: string): Promise<Fund[]> {
  const rows = await db
    .select({
      securityId: securities.id,
      ticker: securities.tickerSymbol,
      name: securities.name,
      type: securities.type,
      value: sql<string>`sum(coalesce(${holdings.institutionValue}, 0))`,
    })
    .from(holdings)
    .innerJoin(securities, eq(securities.id, holdings.securityId))
    .innerJoin(connections, eq(connections.id, holdings.connectionId))
    .where(and(eq(connections.plaidEnv, env), isNull(connections.removedAt), isNull(holdings.removedAt), inArray(securities.type, ["etf", "mutual fund"])))
    .groupBy(securities.id);
  const facts = rows.length
    ? new Map((await db.select().from(fundFacts).where(inArray(fundFacts.securityId, rows.map((r) => r.securityId)))).map((f) => [f.securityId, f]))
    : new Map();
  return rows.map((r) => ({ ...r, value: Number(r.value), facts: facts.get(r.securityId) ?? null })).sort((a, b) => b.value - a.value);
}

/** Confirmed Look-through allocations, for splitting Funds by Asset class. */
export async function confirmedAllocations(db: Db): Promise<Map<string, Allocation>> {
  const rows = await db.select().from(fundFacts).where(and(isNotNull(fundFacts.confirmedAt), isNotNull(fundFacts.allocation)));
  return new Map(rows.map((r) => [r.securityId, r.allocation as Allocation]));
}

const g = globalThis as typeof globalThis & { __leaflyFundLookup?: Promise<number> };

/**
 * Has Claude look up every unconfirmed Fund on the public web. The prompt holds only each
 * Fund's public name, Ticker symbol and type (docs/adr/0010). Returns how many it found.
 */
export function lookUpFunds(db: Db, env: string, runner: AiRunner): Promise<number> {
  g.__leaflyFundLookup ??= (async () => {
    const funds = (await listFunds(db, env)).filter((f) => !f.facts?.confirmedAt);
    if (funds.length === 0) return 0;
    const list = funds
      .map((f, i) => `${i + 1}. ${f.name ?? "(no name)"}; ${f.ticker ? `Ticker symbol ${f.ticker}` : "no Ticker symbol"}; ${f.type === "etf" ? "ETF" : "mutual fund"}`)
      .join("\n");
    const { data } = await runner.run({
      web: true,
      prompt: `For each Fund below, find its Look-through allocation (the percent of the Fund in stocks, bonds, cash, real estate, crypto and other, from what it holds) and its Expense ratio, from the Fund company's factsheet or another reliable public source. Funds from workplace retirement plans often have no Ticker symbol: search by name, and if you can't identify the Fund with confidence, return null rather than a near match.\n\n${list}`,
      schema: z.toJSONSchema(LookupSchema, { target: "draft-07" }), // the CLI validates draft-07
    });
    const parsed = LookupSchema.safeParse(data);
    if (!parsed.success) throw new Error("Claude's answer didn't come back in the right shape. Try again.");
    let found = 0;
    for (const r of parsed.data.funds) {
      const fund = funds[r.id - 1];
      if (!fund) continue;
      const allocation = r.allocation && toAllocation(Object.fromEntries(ASSET_CLASSES.map((c) => [c, r.allocation![KEYS[c]]])));
      if (allocation) found++;
      const values = {
        allocation: allocation ?? null,
        expenseRatio: r.expenseRatio === null ? null : String(r.expenseRatio),
        broadIndex: r.broadIndex,
        sources: r.sources.filter((u) => /^https?:\/\//.test(u)).slice(0, 5),
        asOf: r.asOf?.slice(0, 60) ?? null,
        note: r.note.slice(0, 400),
        source: "claude",
        updatedAt: new Date(),
        confirmedAt: null,
      };
      await db.insert(fundFacts).values({ securityId: fund.securityId, ...values }).onConflictDoUpdate({ target: fundFacts.securityId, set: values });
    }
    return found;
  })().finally(() => (g.__leaflyFundLookup = undefined));
  return g.__leaflyFundLookup;
}

/** A problem with the owner's input, shown as-is. */
export class FundFactsError extends Error {}

/** The owner confirms Claude's figures as they are. */
export async function confirmFundFacts(db: Db, securityId: string): Promise<void> {
  const [row] = await db
    .update(fundFacts)
    .set({ confirmedAt: new Date() })
    .where(and(eq(fundFacts.securityId, securityId), isNotNull(fundFacts.allocation)))
    .returning();
  if (!row) throw new FundFactsError("There's no Look-through allocation to confirm yet.");
}

/** The owner enters or corrects the figures, which counts as confirming them. */
export async function saveFundFacts(
  db: Db,
  securityId: string,
  percents: Partial<Record<AssetClass, number>>,
  expenseRatio: number | null,
  broadIndex = false,
): Promise<void> {
  const allocation = toAllocation(percents);
  if (!allocation) throw new FundFactsError("The Asset class percentages must add up to 100.");
  if (expenseRatio !== null && !(expenseRatio >= 0 && expenseRatio <= 5)) throw new FundFactsError("Enter the Expense ratio as a percent between 0 and 5, such as 0.03.");
  const values = { allocation, expenseRatio: expenseRatio === null ? null : String(expenseRatio), broadIndex, source: "owner", updatedAt: new Date(), confirmedAt: new Date() };
  await db.insert(fundFacts).values({ securityId, ...values }).onConflictDoUpdate({ target: fundFacts.securityId, set: values });
}
