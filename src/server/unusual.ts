import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { envOf, type Deps } from "./connections";
import type { Db } from "./db";
import { accounts, appSettings, connections, expectedMerchants, transactions, unusualCharges } from "./db/schema";
import { merchantKey } from "./recurring";
import { send } from "./sync/health";

/**
 * Unusual charges: a new charge from a merchant never charged before, or above the owner's
 * threshold. Flagged after each Sync and notified once (docs/plan.md, "Notifications").
 */

const THRESHOLD_KEY = "unusual-charge-threshold";
/** Only charges this recent when first seen are new; older ones arrived with history. */
const NEW_WITHIN_DAYS = 7;
/** More new Unusual charges than this in one Sync become one summary notification. */
const MAX_SEPARATE = 3;
/** Marking a charge expected also covers later ones up to this much larger. */
const EXPECTED_MARGIN = 1.2;

const DAY = 86_400_000;
const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

/** The owner's threshold in dollars, or null when unset (only unfamiliar merchants are flagged). */
export async function getThreshold(db: Db): Promise<number | null> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, THRESHOLD_KEY));
  return typeof row?.value === "number" ? row.value : null;
}

export async function setThreshold(db: Db, dollars: number | null): Promise<void> {
  if (dollars === null) {
    await db.delete(appSettings).where(eq(appSettings.key, THRESHOLD_KEY));
    return;
  }
  if (!Number.isFinite(dollars) || dollars <= 0 || dollars > 10_000_000) throw new RangeError("Threshold must be a positive amount.");
  await db
    .insert(appSettings)
    .values({ key: THRESHOLD_KEY, value: dollars })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: dollars, updatedAt: new Date() } });
}

/** Flags new Unusual charges in the current Plaid environment and notifies the owner. Returns how many. */
export async function flagUnusual(deps: Deps): Promise<number> {
  const { db } = deps;
  const env = envOf(deps);
  const threshold = await getThreshold(db);
  const rows = await db
    .select({
      id: transactions.id,
      connectionId: transactions.connectionId,
      date: transactions.date,
      amount: transactions.amount,
      name: transactions.name,
      merchantName: transactions.merchantName,
      firstSeenAt: transactions.firstSeenAt,
      flagged: unusualCharges.transactionId,
    })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .innerJoin(connections, eq(connections.id, transactions.connectionId))
    .leftJoin(unusualCharges, eq(unusualCharges.transactionId, transactions.id))
    .where(
      and(
        eq(connections.plaidEnv, env),
        isNull(transactions.removedAt),
        // Posted only: a Pending charge is replaced by its Posted one, which would flag twice.
        eq(transactions.pending, false),
        inArray(accounts.type, ["depository", "credit"]),
      ),
    );
  const expected = new Map(
    (await db.select().from(expectedMerchants).where(eq(expectedMerchants.plaidEnv, env))).map((e) => [e.merchantKey, Number(e.upTo)]),
  );
  // Each merchant's earliest Transaction (by date, then id), to tell whether a charge is its first.
  const first = new Map<string, { date: string; id: string }>();
  for (const r of rows) {
    const k = merchantKey(r.merchantName, r.name);
    const f = first.get(k);
    if (!f || r.date < f.date || (r.date === f.date && r.id < f.id)) first.set(k, r);
  }

  const found: { id: string; connectionId: string; merchant: string; amount: number; unfamiliar: boolean; overThreshold: boolean }[] = [];
  for (const r of rows) {
    const amount = Number(r.amount);
    if (r.flagged || amount <= 0) continue;
    if (r.firstSeenAt.getTime() - Date.parse(r.date) > NEW_WITHIN_DAYS * DAY) continue;
    const k = merchantKey(r.merchantName, r.name);
    const upTo = expected.get(k);
    const unfamiliar = upTo === undefined && first.get(k)!.id === r.id;
    const overThreshold = threshold !== null && amount > threshold && !(upTo !== undefined && amount <= upTo);
    if (unfamiliar || overThreshold) found.push({ id: r.id, connectionId: r.connectionId, merchant: r.merchantName ?? r.name, amount, unfamiliar, overThreshold });
  }
  if (found.length === 0) return 0;

  await db.insert(unusualCharges).values(found.map((f) => ({ transactionId: f.id, plaidEnv: env, unfamiliar: f.unfamiliar, overThreshold: f.overThreshold })));
  if (found.length > MAX_SEPARATE) {
    await send(deps, "unusual_charge", null, `${found.length} Unusual charges`, "Open Leafly's Dashboard to review them.");
  } else {
    for (const f of found) {
      const why = [f.unfamiliar && "A merchant you haven't paid before.", f.overThreshold && `Above your ${money(threshold!)} threshold.`]
        .filter(Boolean)
        .join(" ");
      await send(deps, "unusual_charge", f.connectionId, `Unusual charge: ${money(f.amount)} at ${f.merchant}`, why);
    }
  }
  return found.length;
}

/** Flagged charges the owner hasn't marked as expected, newest first. */
export async function listUnusual(db: Db, env: string) {
  return db
    .select({
      id: transactions.id,
      date: transactions.date,
      amount: transactions.amount,
      name: transactions.name,
      merchantName: transactions.merchantName,
      unfamiliar: unusualCharges.unfamiliar,
      overThreshold: unusualCharges.overThreshold,
      accountName: accounts.name,
    })
    .from(unusualCharges)
    .innerJoin(transactions, eq(transactions.id, unusualCharges.transactionId))
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .where(and(eq(unusualCharges.plaidEnv, env), isNull(unusualCharges.expectedAt), isNull(transactions.removedAt)))
    .orderBy(desc(transactions.date), desc(transactions.id));
}

/**
 * Marks a flagged charge as expected, and remembers its merchant with room for a bit more, so
 * similar charges aren't flagged again. Returns false if it isn't a flagged charge.
 */
export async function markExpected(db: Db, env: string, transactionId: string): Promise<boolean> {
  const [t] = await db
    .select({ amount: transactions.amount, name: transactions.name, merchantName: transactions.merchantName })
    .from(unusualCharges)
    .innerJoin(transactions, eq(transactions.id, unusualCharges.transactionId))
    .where(and(eq(unusualCharges.transactionId, transactionId), eq(unusualCharges.plaidEnv, env)));
  if (!t) return false;
  const upTo = String(Math.round(Number(t.amount) * EXPECTED_MARGIN * 100) / 100);
  await db.transaction(async (tx) => {
    await tx.update(unusualCharges).set({ expectedAt: new Date() }).where(eq(unusualCharges.transactionId, transactionId));
    await tx
      .insert(expectedMerchants)
      .values({ plaidEnv: env, merchantKey: merchantKey(t.merchantName, t.name), upTo })
      .onConflictDoUpdate({
        target: [expectedMerchants.plaidEnv, expectedMerchants.merchantKey],
        set: { upTo: sql`greatest(${expectedMerchants.upTo}, excluded.up_to)`, updatedAt: new Date() },
      });
  });
  return true;
}
