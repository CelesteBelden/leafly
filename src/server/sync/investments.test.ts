import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { PlaidError } from "plaid";
import { eq } from "drizzle-orm";
import { openDb, type Db } from "../db";
import {
  accounts,
  connections,
  holdings,
  notifications,
  investmentTransactions,
  plaidPayloads,
  securities,
  transactions,
} from "../db/schema";
import { accessTokenSecret, type Deps } from "../connections";
import type { Plaid } from "../plaid/client";
import type { SecretStore } from "../secret-store";
import { syncConnection } from "./index";
import { listHoldings } from "./investments";

class MemorySecrets implements SecretStore {
  map = new Map<string, string>();
  async get(n: string) { return this.map.get(n); }
  async set(n: string, v: string) { this.map.set(n, v); }
  async delete(n: string) { this.map.delete(n); }
}

const account = { account_id: "acc-401k", name: "401(k)", official_name: null, mask: "4444", type: "investment", subtype: "401k", balances: { current: 23000, available: null, iso_currency_code: "USD" } };
const vti = { security_id: "sec-vti", name: "Vanguard Total Stock Market ETF", ticker_symbol: "VTI", type: "etf", subtype: "etf", is_cash_equivalent: false, close_price: 300.12, close_price_as_of: "2026-11-27", iso_currency_code: "USD", sector: null, industry: null };
const trust = { security_id: "sec-trust", name: "BlackRock LifePath 2055 Trust", ticker_symbol: null, type: "mutual fund", subtype: null, is_cash_equivalent: false, close_price: null, close_price_as_of: null, iso_currency_code: "USD", sector: null, industry: null };
const holding = (security_id: string, quantity: number, value: number) => ({ account_id: "acc-401k", security_id, quantity, institution_price: value / quantity, institution_price_as_of: "2026-11-27", institution_value: value, cost_basis: value * 0.8, iso_currency_code: "USD" });
const invTx = (id: string, over: Record<string, unknown> = {}) => ({ investment_transaction_id: id, account_id: "acc-401k", security_id: "sec-vti", date: "2026-11-01", name: "BUY VTI", quantity: 2, amount: 600, price: 300, fees: 0, type: "buy", subtype: "buy", iso_currency_code: "USD", ...over });

const holdingsRes = (list: object[], secs: object[] = [vti, trust]) => ({ accounts: [account], holdings: list, securities: secs, item: {}, request_id: "r" });
/** A fake core.Page over one or more /investments/transactions/get responses. */
function txPages(...pages: { investment_transactions: object[] }[]) {
  const make = (i: number): unknown => ({
    response: { accounts: [account], securities: [vti], item: {}, total_investment_transactions: 0, request_id: "r", ...pages[i] },
    hasNextPage: () => i + 1 < pages.length,
    getNextPage: async () => make(i + 1),
  });
  return make(0);
}
const plaidError = (code: string) => new PlaidError({ message: code, statusCode: 400, body: { error_code: code, error_message: `msg ${code}` } });

function fakePlaid(opts: { holdings: unknown; txPages?: unknown; holdingsError?: Error }) {
  return {
    transactions: { sync: vi.fn(async () => { throw plaidError("PRODUCTS_NOT_SUPPORTED"); }) },
    investments: {
      getHoldings: vi.fn(async () => {
        if (opts.holdingsError) throw opts.holdingsError;
        return opts.holdings;
      }),
      getTransactions: vi.fn<(req: { start_date: string; end_date: string }) => Promise<unknown>>(async () => opts.txPages ?? txPages({ investment_transactions: [] })),
    },
  };
}

let db: Db;
let close: () => Promise<void>;
let secrets: MemorySecrets;
const CONN = "00000000-0000-4000-8000-0000000000aa";
const NOW = new Date("2026-11-28T12:00:00Z");

beforeAll(async () => ({ db, close } = await openDb()));
afterAll(() => close());
beforeEach(async () => {
  for (const t of [notifications, plaidPayloads, investmentTransactions, holdings, securities, transactions, accounts, connections]) await db.delete(t);
  secrets = new MemorySecrets();
  await db.insert(connections).values({ id: CONN, plaidItemId: "item-inv", institutionId: "ins_12", institutionName: "Fidelity", kind: "investment", plaidEnv: "sandbox" });
  await secrets.set(accessTokenSecret(CONN), "access-sandbox-inv");
});
const depsWith = (plaid: object, now = NOW): Deps => ({ db, plaid: plaid as unknown as Plaid, secrets, env: "sandbox", now: () => now });

describe("investment Sync", () => {
  test("stores Holdings, Securities (with type and closing price) and investment Transactions", async () => {
    const plaid = fakePlaid({
      holdings: holdingsRes([holding("sec-vti", 50, 15006), holding("sec-trust", 300, 8000)]),
      txPages: txPages({ investment_transactions: [invTx("it1")] }, { investment_transactions: [invTx("it2", { type: "cash", subtype: "dividend", amount: -12.3, quantity: null })] }),
    });
    const r = await syncConnection(depsWith(plaid), CONN);
    expect(r).toMatchObject({ ok: true, historyStatus: "NO_TRANSACTIONS", investments: { status: "ok", holdings: 2, investmentTransactions: 2 } });

    const list = await listHoldings(db, CONN);
    expect(list.map((h) => [h.security.tickerSymbol, h.quantity, h.institutionValue])).toEqual([
      ["VTI", "50.00000000", "15006.0000"],
      [null, "300.00000000", "8000.0000"],
    ]);
    expect(list[0].security).toMatchObject({ type: "etf", closePrice: "300.120000", closePriceAsOf: "2026-11-27" });
    expect(list[1].security).toMatchObject({ type: "mutual fund", closePrice: null });

    const txs = await db.select().from(investmentTransactions);
    expect(txs.map((t) => [t.id, t.type, t.subtype, t.amount])).toEqual([
      ["it1", "buy", "buy", "600.0000"],
      ["it2", "cash", "dividend", "-12.3000"],
    ]);
    expect((await db.select().from(accounts))[0]).toMatchObject({ subtype: "401k", currentBalance: "23000.0000" });
    const endpoints = (await db.select().from(plaidPayloads)).map((p) => p.endpoint);
    expect(endpoints.filter((e) => e.startsWith("/investments"))).toEqual([
      "/investments/holdings/get",
      "/investments/transactions/get",
      "/investments/transactions/get",
    ]);
  });

  test("first Sync asks for 24 months; later Syncs overlap the last one by 30 days", async () => {
    const plaid = fakePlaid({ holdings: holdingsRes([holding("sec-vti", 1, 300)]) });
    await syncConnection(depsWith(plaid), CONN);
    expect(plaid.investments.getTransactions.mock.calls[0][0]).toMatchObject({ start_date: "2024-11-28", end_date: "2026-11-28" });
    await syncConnection(depsWith(plaid, new Date("2026-12-05T12:00:00Z")), CONN);
    expect(plaid.investments.getTransactions.mock.calls[1][0]).toMatchObject({ start_date: "2026-10-29", end_date: "2026-12-05" });
  });

  test("a Holding that's no longer reported is marked removed, and comes back if it reappears", async () => {
    await syncConnection(depsWith(fakePlaid({ holdings: holdingsRes([holding("sec-vti", 50, 15000), holding("sec-trust", 300, 8000)]) })), CONN);
    await syncConnection(depsWith(fakePlaid({ holdings: holdingsRes([holding("sec-vti", 50, 15000)]) })), CONN);
    expect((await listHoldings(db, CONN)).map((h) => h.securityId)).toEqual(["sec-vti"]);
    const [gone] = await db.select().from(holdings).where(eq(holdings.securityId, "sec-trust"));
    expect(gone.removedAt).toBeInstanceOf(Date);

    await syncConnection(depsWith(fakePlaid({ holdings: holdingsRes([holding("sec-vti", 50, 15000), holding("sec-trust", 10, 300)]) })), CONN);
    expect((await listHoldings(db, CONN)).map((h) => h.securityId).sort()).toEqual(["sec-trust", "sec-vti"]);
  });

  test("an empty Holdings response marks everything removed", async () => {
    await syncConnection(depsWith(fakePlaid({ holdings: holdingsRes([holding("sec-vti", 50, 15000)]) })), CONN);
    await syncConnection(depsWith(fakePlaid({ holdings: holdingsRes([]) })), CONN);
    expect(await listHoldings(db, CONN)).toHaveLength(0);
  });

  test("re-fetching the same investment Transactions creates no duplicates", async () => {
    const opts = { holdings: holdingsRes([holding("sec-vti", 1, 300)]), txPages: txPages({ investment_transactions: [invTx("it1")] }) };
    await syncConnection(depsWith(fakePlaid(opts)), CONN);
    await syncConnection(depsWith(fakePlaid({ ...opts, txPages: txPages({ investment_transactions: [invTx("it1", { amount: 601 })] }) })), CONN);
    const txs = await db.select().from(investmentTransactions);
    expect(txs).toHaveLength(1);
    expect(txs[0].amount).toBe("601.0000");
  });

  test("Plaid still preparing the data is reported as preparing, not as an error", async () => {
    const r = await syncConnection(depsWith(fakePlaid({ holdings: null, holdingsError: plaidError("PRODUCT_NOT_READY") })), CONN);
    expect(r).toMatchObject({ ok: true, investments: { status: "preparing" } });
    expect((await db.select().from(connections))[0].investmentsSyncedThrough).toBeNull();
  });

  test("a real failure is reported and changes nothing", async () => {
    const r = await syncConnection(depsWith(fakePlaid({ holdings: null, holdingsError: plaidError("ITEM_LOGIN_REQUIRED") })), CONN);
    expect(r).toMatchObject({ ok: false, code: "ITEM_LOGIN_REQUIRED" });
    expect(await db.select().from(holdings)).toHaveLength(0);
  });

  test("bank Connections never call the investments endpoints", async () => {
    await db.update(connections).set({ kind: "bank" });
    const plaid = fakePlaid({ holdings: holdingsRes([]) });
    await syncConnection(depsWith(plaid), CONN);
    expect(plaid.investments.getHoldings).not.toHaveBeenCalled();
  });
});
