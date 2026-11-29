import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "../db";
import { appSettings } from "../db/schema";

/**
 * The owner's six-digit PIN (see GLOSSARY.md). It guards Approvals, Policy revisions, and
 * adding or removing a Connection. Only a scrypt hash is stored.
 *
 * Six digits allow only a million combinations, so the lockout (not the hash) is what stops
 * guessing. The hash just keeps the PIN itself out of the database.
 */
export const PIN_PATTERN = /^\d{6}$/;
export const MAX_ATTEMPTS = 5;
export const LOCK_MS = 15 * 60 * 1000;

const PIN_KEY = "pin";
const ATTEMPTS_KEY = "pin-attempts";
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

type StoredPin = { algo: "scrypt"; N: number; r: number; p: number; salt: string; hash: string };
type Attempts = { failed: number; lockedUntil: string | null };

export type PinCheck =
  | { ok: true }
  | { ok: false; reason: "not-set" | "invalid" }
  | { ok: false; reason: "wrong"; attemptsLeft: number }
  | { ok: false; reason: "locked"; lockedUntil: Date };

export async function isPinSet(db: Db): Promise<boolean> {
  return (await read<StoredPin>(db, PIN_KEY)) !== undefined;
}

/** Sets the PIN on first run. Fails if a PIN already exists: changing it needs the current PIN. */
export async function setInitialPin(db: Db, pin: string): Promise<void> {
  assertValid(pin);
  if (await isPinSet(db)) throw new Error("A PIN is already set");
  await write(db, PIN_KEY, await hashPin(pin));
}

/** Replaces the PIN. Callers must verify the current PIN first, for example with `pinGuarded`. */
export async function replacePin(db: Db, newPin: string): Promise<void> {
  assertValid(newPin);
  await write(db, PIN_KEY, await hashPin(newPin));
}

// Checks run one at a time, so concurrent attempts can't race past the failure count.
let queue: Promise<unknown> = Promise.resolve();

export function verifyPin(db: Db, pin: string, now: Date = new Date()): Promise<PinCheck> {
  const run = queue.then(() => check(db, pin, now));
  queue = run.catch(() => undefined);
  return run;
}

async function check(db: Db, pin: string, now: Date): Promise<PinCheck> {
  const stored = await read<StoredPin>(db, PIN_KEY);
  if (!stored) return { ok: false, reason: "not-set" };

  const attempts = (await read<Attempts>(db, ATTEMPTS_KEY)) ?? { failed: 0, lockedUntil: null };
  if (attempts.lockedUntil && new Date(attempts.lockedUntil) > now) {
    return { ok: false, reason: "locked", lockedUntil: new Date(attempts.lockedUntil) };
  }
  // A malformed PIN can never match, so it doesn't use up an attempt.
  if (!PIN_PATTERN.test(pin)) return { ok: false, reason: "invalid" };

  if (await matches(pin, stored)) {
    await write(db, ATTEMPTS_KEY, { failed: 0, lockedUntil: null } satisfies Attempts);
    return { ok: true };
  }

  const failed = attempts.lockedUntil ? 1 : attempts.failed + 1; // an expired lock starts a fresh count
  if (failed >= MAX_ATTEMPTS) {
    const lockedUntil = new Date(now.getTime() + LOCK_MS);
    await write(db, ATTEMPTS_KEY, { failed: 0, lockedUntil: lockedUntil.toISOString() } satisfies Attempts);
    return { ok: false, reason: "locked", lockedUntil };
  }
  await write(db, ATTEMPTS_KEY, { failed, lockedUntil: null } satisfies Attempts);
  return { ok: false, reason: "wrong", attemptsLeft: MAX_ATTEMPTS - failed };
}

function assertValid(pin: string) {
  if (!PIN_PATTERN.test(pin)) throw new Error("PIN must be exactly 6 digits");
}

async function hashPin(pin: string): Promise<StoredPin> {
  const salt = randomBytes(16);
  const hash = await scrypt(pin, salt, 32, SCRYPT);
  const { N, r, p } = SCRYPT;
  return { algo: "scrypt", N, r, p, salt: salt.toString("base64"), hash: hash.toString("base64") };
}

async function matches(pin: string, stored: StoredPin): Promise<boolean> {
  const expected = Buffer.from(stored.hash, "base64");
  const actual = await scrypt(pin, Buffer.from(stored.salt, "base64"), expected.length, {
    N: stored.N,
    r: stored.r,
    p: stored.p,
    maxmem: SCRYPT.maxmem,
  });
  return timingSafeEqual(actual, expected);
}

function scrypt(pin: string, salt: Buffer, keylen: number, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCb(pin, salt, keylen, options, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

async function read<T>(db: Db, key: string): Promise<T | undefined> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, key));
  return row?.value as T | undefined;
}

async function write(db: Db, key: string, value: unknown): Promise<void> {
  await db
    .insert(appSettings)
    .values({ key, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
}
