import { and, eq, gte } from "drizzle-orm";
import type { Deps } from "../connections";
import { connections, notifications } from "../db/schema";
import { SilentNotifier } from "../notifier";

/**
 * Plaid error codes that mean the owner has to log in to the Institution again
 * (Re-authentication through Link's update mode) before Sync can work.
 */
export const LOGIN_CODES = new Set([
  "ITEM_LOGIN_REQUIRED",
  "INVALID_CREDENTIALS",
  "INVALID_MFA",
  "INVALID_UPDATED_USERNAME",
  "ITEM_LOCKED",
  "USER_SETUP_REQUIRED",
  "INSUFFICIENT_CREDENTIALS",
  "ACCESS_NOT_GRANTED",
  "NO_ACCOUNTS",
  "PENDING_EXPIRATION",
  "PENDING_DISCONNECT",
]);

/** Failures in a row before the owner is told Sync keeps failing (hourly: about 3 hours). */
export const FAILING_AFTER = 3;
/** Warn this long before an Institution's consent expires. */
export const CONSENT_WARNING_MS = 14 * 86_400_000;

type Outcome = { ok: true } | { ok: false; error: string; code?: string };

/**
 * Records a Sync's outcome on the Connection and notifies on a change worth acting on: it
 * just started needing Re-authentication, or it just reached FAILING_AFTER failures in a row.
 * Never notifies for routine success, and never twice for the same episode.
 */
export async function recordSyncOutcome(deps: Deps, connectionId: string, outcome: Outcome): Promise<void> {
  const [c] = await deps.db.select().from(connections).where(eq(connections.id, connectionId));
  if (!c) return;

  if (outcome.ok) {
    await deps.db
      .update(connections)
      .set({ health: "ok", lastError: null, lastErrorCode: null, consecutiveFailures: 0 })
      .where(eq(connections.id, connectionId));
    return;
  }

  const failures = c.consecutiveFailures + 1;
  const needsLogin = Boolean(outcome.code && LOGIN_CODES.has(outcome.code));
  const health = needsLogin ? "login_required" : failures >= FAILING_AFTER ? "failing" : c.health === "login_required" ? "login_required" : "ok";
  await deps.db
    .update(connections)
    .set({ health, lastError: outcome.error, lastErrorCode: outcome.code ?? null, consecutiveFailures: failures })
    .where(eq(connections.id, connectionId));

  if (needsLogin && c.health !== "login_required") {
    await send(deps, "reauth", connectionId, `${c.institutionName} needs you to log in again`, "Syncing has stopped. Open Leafly → Connections and choose Re-authenticate.");
  } else if (!needsLogin && failures === FAILING_AFTER) {
    await send(deps, "sync_failing", connectionId, `${c.institutionName} keeps failing to sync`, `The last ${FAILING_AFTER} Syncs failed: ${outcome.error}`);
  }
}

/** Warns once per consent period when a Connection's consent expires within two weeks. */
export async function checkConsentExpiry(deps: Deps, connectionId: string): Promise<void> {
  const [c] = await deps.db.select().from(connections).where(eq(connections.id, connectionId));
  if (!c?.consentExpiresAt) return;
  const now = deps.now?.() ?? new Date();
  const left = c.consentExpiresAt.getTime() - now.getTime();
  if (left > CONSENT_WARNING_MS) return;
  const since = new Date(c.consentExpiresAt.getTime() - CONSENT_WARNING_MS - 86_400_000);
  const already = await deps.db
    .select()
    .from(notifications)
    .where(and(eq(notifications.connectionId, connectionId), eq(notifications.kind, "consent_expiring"), gte(notifications.createdAt, since)));
  if (already.length > 0) return;
  const when = c.consentExpiresAt.toLocaleDateString("en-US", { month: "long", day: "numeric" });
  await send(
    deps,
    "consent_expiring",
    connectionId,
    `${c.institutionName} access ${left > 0 ? `expires ${when}` : "has expired"}`,
    "Open Leafly → Connections and choose Re-authenticate to renew it.",
  );
}

/** Records a notification and shows it to the owner. */
export async function send(deps: Deps, kind: string, connectionId: string | null, title: string, body: string) {
  await deps.db.insert(notifications).values({ kind, title, body, connectionId });
  await (deps.notifier ?? new SilentNotifier()).notify(title, body);
}

/** Whether a consent expiry is within the warning window (or already past). */
export function consentExpiresSoon(expiresAt: Date | null, now: Date = new Date()): boolean {
  return expiresAt !== null && expiresAt.getTime() - now.getTime() < CONSENT_WARNING_MS;
}
