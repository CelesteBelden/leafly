import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { PlaidError } from "plaid";
import { openDb, type Db } from "../db";
import { accounts, appSettings, connections, notifications, plaidPayloads, transactions } from "../db/schema";
import { accessTokenSecret, type Deps } from "../connections";
import type { Plaid } from "../plaid/client";
import type { Scheduler } from "../scheduler";
import type { SecretStore } from "../secret-store";
import { refreshInvestments, startHourlySync, syncEverything, syncIfStale } from "./schedule";

class MemorySecrets implements SecretStore {
  map = new Map<string, string>();
  async get(n: string) { return this.map.get(n); }
  async set(n: string, v: string) { this.map.set(n, v); }
  async delete(n: string) { this.map.delete(n); }
}
const plaidError = (code: string) => new PlaidError({ message: code, statusCode: 400, body: { error_code: code, error_message: `msg ${code}` } });

function fakePlaid(refresh: () => Promise<unknown> = async () => ({})) {
  return {
    transactions: {
      sync: vi.fn(async () => ({ added: [], modified: [], removed: [], next_cursor: "c1", has_more: false, transactions_update_status: "HISTORICAL_UPDATE_COMPLETE", accounts: [] })),
      refresh: vi.fn(refresh),
    },
  };
}

let db: Db;
let close: () => Promise<void>;
let secrets: MemorySecrets;
const CONN = "00000000-0000-4000-8000-0000000000bb";

beforeAll(async () => ({ db, close } = await openDb()));
afterAll(() => close());
beforeEach(async () => {
  for (const t of [notifications, plaidPayloads, transactions, accounts, appSettings, connections]) await db.delete(t);
  secrets = new MemorySecrets();
  await db.insert(connections).values({ id: CONN, plaidItemId: "item-s", institutionId: "ins_1", institutionName: "First Platypus Bank", kind: "bank", plaidEnv: "sandbox" });
  await secrets.set(accessTokenSecret(CONN), "access-sandbox-s");
});
const depsAt = (plaid: object, iso: string): Deps => ({ db, plaid: plaid as unknown as Plaid, secrets, env: "sandbox", now: () => new Date(iso) });

describe("refreshInvestments", () => {
  test("asks only investment Connections for fresh data, and reports one that can't", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const BRK = "00000000-0000-4000-8000-0000000000cc";
    const OLD = "00000000-0000-4000-8000-0000000000dd";
    await db.insert(connections).values([
      { id: BRK, plaidItemId: "item-b", institutionId: "ins_12", institutionName: "Fidelity", kind: "investment", plaidEnv: "sandbox" },
      { id: OLD, plaidItemId: "item-o", institutionId: "ins_13", institutionName: "Gone", kind: "investment", plaidEnv: "sandbox", removedAt: new Date() },
    ]);
    await secrets.set(accessTokenSecret(BRK), "access-sandbox-b");
    const refresh = vi.fn(async () => ({}));
    const d = depsAt({ ...fakePlaid(), investments: { refresh } }, "2026-11-28T12:00:00Z");
    expect(await refreshInvestments(d)).toEqual([{ institutionName: "Fidelity", ok: true }]);
    expect(refresh).toHaveBeenCalledExactlyOnceWith({ access_token: "access-sandbox-b" });

    refresh.mockRejectedValueOnce(plaidError("PRODUCTS_NOT_SUPPORTED"));
    expect(await refreshInvestments(d)).toEqual([{ institutionName: "Fidelity", ok: false, code: "PRODUCTS_NOT_SUPPORTED" }]);
    warn.mockRestore();
  });

  test("the hourly Sync never asks for it", async () => {
    const refresh = vi.fn(async () => ({}));
    await syncEverything(depsAt({ ...fakePlaid(), investments: { refresh } }, "2026-11-28T12:00:00Z"));
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("syncEverything", () => {
  test("syncs, then asks Plaid to refresh each bank for the next Sync", async () => {
    const plaid = fakePlaid();
    await syncEverything(depsAt(plaid, "2026-11-28T12:00:00Z"));
    expect(plaid.transactions.sync).toHaveBeenCalledOnce();
    expect(plaid.transactions.refresh).toHaveBeenCalledWith({ access_token: "access-sandbox-s" });
    expect(plaid.transactions.sync.mock.invocationCallOrder[0]).toBeLessThan(plaid.transactions.refresh.mock.invocationCallOrder[0]);
  });

  test("a refresh Plaid won't do is skipped quietly; the Sync still succeeds", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const plaid = fakePlaid(async () => { throw plaidError("PRODUCT_NOT_ENABLED"); });
    const [r] = await syncEverything(depsAt(plaid, "2026-11-28T12:00:00Z"));
    expect(r.ok).toBe(true);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  test("an unexpected refresh failure is logged with Plaid's code only", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await syncEverything(depsAt(fakePlaid(async () => { throw plaidError("RATE_LIMIT_EXCEEDED"); }), "2026-11-28T12:00:00Z"));
    expect(warn).toHaveBeenCalledWith("[leafly] refresh skipped for First Platypus Bank: RATE_LIMIT_EXCEEDED");
    warn.mockRestore();
  });
});

describe("syncIfStale", () => {
  test("syncs on first open, skips within 5 minutes, syncs again after", async () => {
    const plaid = fakePlaid();
    expect(await syncIfStale(depsAt(plaid, "2026-11-28T12:00:00Z"))).not.toBeNull();
    expect(await syncIfStale(depsAt(plaid, "2026-11-28T12:04:59Z"))).toBeNull();
    expect(await syncIfStale(depsAt(plaid, "2026-11-28T12:05:00Z"))).not.toBeNull();
    expect(plaid.transactions.sync).toHaveBeenCalledTimes(2);
  });
});

describe("startHourlySync", () => {
  test("registers one hourly job per process that runs a full Sync", async () => {
    const jobs: { name: string; ms: number; task: () => Promise<void> }[] = [];
    const stopFn = vi.fn();
    const scheduler: Scheduler = { every: (name, ms, task) => (jobs.push({ name, ms, task }), stopFn) };
    const plaid = fakePlaid();
    const getDeps = async () => depsAt(plaid, "2026-11-28T12:00:00Z");

    const stop = startHourlySync(scheduler, getDeps);
    startHourlySync(scheduler, getDeps); // a second call (say, a hot reload) doesn't double up
    expect(jobs).toEqual([expect.objectContaining({ name: "hourly-sync", ms: 60 * 60 * 1000 })]);

    await jobs[0].task();
    expect(plaid.transactions.sync).toHaveBeenCalledOnce();
    stop();
    expect(stopFn).toHaveBeenCalled();
  });
});
