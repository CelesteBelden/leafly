import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { openDb, type Db } from "../db";
import { appSettings } from "../db/schema";
import { isPinSet, LOCK_MS, replacePin, setInitialPin, verifyPin } from "./index";
import { PinActionError, pinGuarded } from "./guard";

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => ({ db, close } = await openDb()));
afterAll(() => close());
beforeEach(async () => {
  await db.delete(appSettings);
});

const t0 = new Date("2026-11-28T12:00:00Z");
const later = (ms: number) => new Date(t0.getTime() + ms);

describe("setting the PIN", () => {
  test("stores only a hash", async () => {
    expect(await isPinSet(db)).toBe(false);
    await setInitialPin(db, "123456");
    expect(await isPinSet(db)).toBe(true);
    const rows = await db.select().from(appSettings);
    expect(JSON.stringify(rows)).not.toContain("123456");
  });

  test("rejects anything but six digits", async () => {
    for (const bad of ["12345", "1234567", "abcdef", "12 456", ""]) {
      await expect(setInitialPin(db, bad)).rejects.toThrow("6 digits");
    }
  });

  test("can't be set twice on first run", async () => {
    await setInitialPin(db, "123456");
    await expect(setInitialPin(db, "654321")).rejects.toThrow("already set");
  });

  test("replacing it makes only the new PIN work", async () => {
    await setInitialPin(db, "123456");
    await replacePin(db, "654321");
    expect(await verifyPin(db, "654321", t0)).toEqual({ ok: true });
    expect(await verifyPin(db, "123456", t0)).toMatchObject({ reason: "wrong" });
  });
});

describe("verifying the PIN", () => {
  beforeEach(() => setInitialPin(db, "123456"));

  test("accepts the right PIN", async () => {
    expect(await verifyPin(db, "123456", t0)).toEqual({ ok: true });
  });

  test("counts down wrong tries, and a malformed PIN doesn't use one up", async () => {
    expect(await verifyPin(db, "000000", t0)).toEqual({ ok: false, reason: "wrong", attemptsLeft: 4 });
    expect(await verifyPin(db, "abc", t0)).toEqual({ ok: false, reason: "invalid" });
    expect(await verifyPin(db, "000000", t0)).toEqual({ ok: false, reason: "wrong", attemptsLeft: 3 });
  });

  test("locks for 15 minutes after 5 wrong tries, rejecting even the right PIN", async () => {
    for (let i = 0; i < 4; i++) await verifyPin(db, "000000", t0);
    expect(await verifyPin(db, "000000", t0)).toEqual({
      ok: false,
      reason: "locked",
      lockedUntil: later(LOCK_MS),
    });
    expect(await verifyPin(db, "123456", later(LOCK_MS - 1))).toMatchObject({ reason: "locked" });
    expect(await verifyPin(db, "123456", later(LOCK_MS))).toEqual({ ok: true });
  });

  test("an expired lock gives a fresh 5 tries", async () => {
    for (let i = 0; i < 5; i++) await verifyPin(db, "000000", t0);
    expect(await verifyPin(db, "000000", later(LOCK_MS))).toMatchObject({ attemptsLeft: 4 });
  });

  test("the right PIN resets the count", async () => {
    for (let i = 0; i < 4; i++) await verifyPin(db, "000000", t0);
    await verifyPin(db, "123456", t0);
    expect(await verifyPin(db, "000000", t0)).toMatchObject({ attemptsLeft: 4 });
  });

  test("concurrent wrong tries can't slip past the limit", async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => verifyPin(db, "000000", t0)));
    expect(results.filter((r) => !r.ok && r.reason === "wrong")).toHaveLength(4);
    expect(results.filter((r) => !r.ok && r.reason === "locked")).toHaveLength(4);
  });

  test("reports when no PIN is set", async () => {
    await db.delete(appSettings);
    expect(await verifyPin(db, "123456", t0)).toEqual({ ok: false, reason: "not-set" });
  });
});

describe("pinGuarded", () => {
  beforeEach(() => setInitialPin(db, "123456"));
  const form = (fields: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    return f;
  };

  test("runs the action only after the PIN verifies", async () => {
    const action = vi.fn(async () => "Done.");
    const guarded = pinGuarded(async () => db, action);
    expect(await guarded({ status: "idle" }, form({ pin: "000000" }))).toMatchObject({ status: "error" });
    expect(action).not.toHaveBeenCalled();
    expect(await guarded({ status: "idle" }, form({ pin: "123456" }))).toEqual({ status: "done", message: "Done." });
    expect(action).toHaveBeenCalledOnce();
  });

  test("turns a PinActionError into a message", async () => {
    const guarded = pinGuarded(async () => db, async () => {
      throw new PinActionError("New PINs don't match.");
    });
    expect(await guarded({ status: "idle" }, form({ pin: "123456" }))).toEqual({
      status: "error",
      message: "New PINs don't match.",
    });
  });

  test("reports the lock with its end time", async () => {
    const guarded = pinGuarded(async () => db, async () => "Done.");
    let state = await guarded({ status: "idle" }, form({ pin: "000000" }));
    for (let i = 0; i < 4; i++) state = await guarded(state, form({ pin: "000000" }));
    expect(state).toMatchObject({ status: "error", lockedUntil: expect.any(String) });
  });
});
