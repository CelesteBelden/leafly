import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { PlaidError } from "plaid";
import { openDb, type Db } from "../db";
import { accounts, appSettings, connections, notifications, plaidPayloads } from "../db/schema";
import type { Plaid } from "../plaid/client";
import type { SecretStore } from "../secret-store";
import {
  accessTokenSecret,
  completeLink,
  ConnectionError,
  listConnections,
  removeConnection,
  startLink,
  type Deps,
} from "./index";

class MemorySecrets implements SecretStore {
  map = new Map<string, string>();
  async get(n: string) { return this.map.get(n); }
  async set(n: string, v: string) { this.map.set(n, v); }
  async delete(n: string) { this.map.delete(n); }
}

const ACCESS_TOKEN = "access-sandbox-super-secret-token";
const plaidError = (code: string) =>
  new PlaidError({ message: code, statusCode: 400, body: { error_code: code, error_message: `msg ${code}` } });

function fakePlaid() {
  let n = 0;
  return {
    link: {
      createToken: vi.fn<(req: Record<string, unknown>) => Promise<{ link_token: string }>>(async () => ({
        link_token: `link-sandbox-${++n}`,
      })),
    },
    item: {
      exchangePublicToken: vi.fn(async () => ({ access_token: ACCESS_TOKEN, item_id: `item-${n}` })),
      get: vi.fn(async () => ({ item: { institution_id: "ins_109508", institution_name: "First Platypus Bank" } })),
      remove: vi.fn(async () => ({})),
    },
    accounts: {
      get: vi.fn(async () => ({
        accounts: [
          { account_id: "acc-checking", name: "Plaid Checking", official_name: "Plaid Gold Standard 0% Interest Checking", mask: "0000", type: "depository", subtype: "checking", balances: { current: 110, available: 100, iso_currency_code: "USD" } },
          { account_id: "acc-card", name: "Plaid Credit Card", official_name: null, mask: "3333", type: "credit", subtype: "credit card", balances: { current: 410, available: null, iso_currency_code: "USD" } },
        ],
      })),
    },
    institutions: { getById: vi.fn(async () => ({ institution: { name: "From getById" } })) },
    sandbox: {},
  };
}

let db: Db;
let close: () => Promise<void>;
let plaid: ReturnType<typeof fakePlaid>;
let secrets: MemorySecrets;
let deps: Deps;

beforeAll(async () => ({ db, close } = await openDb()));
afterAll(() => close());
beforeEach(async () => {
  await db.delete(notifications);
  await db.delete(plaidPayloads);
  await db.delete(accounts);
  await db.delete(connections);
  await db.delete(appSettings);
  plaid = fakePlaid();
  secrets = new MemorySecrets();
  deps = { db, plaid: plaid as unknown as Plaid, secrets, env: "sandbox" };
});

async function link(institutionId = "ins_109508") {
  const linkToken = await startLink(deps, "bank");
  return completeLink(deps, { linkToken, publicToken: "public-sandbox-1", institutionId });
}

describe("startLink", () => {
  test("a bank Connection asks for Transactions with 24 months of history", async () => {
    await startLink(deps, "bank");
    expect(plaid.link.createToken).toHaveBeenCalledWith(
      expect.objectContaining({ products: ["transactions"], transactions: { days_requested: 730 }, country_codes: ["US"] }),
    );
  });

  test("an investment Connection asks only for Investments, with Transactions optional", async () => {
    await startLink(deps, "investment");
    const req = plaid.link.createToken.mock.calls[0][0];
    expect(req).toMatchObject({ products: ["investments"], optional_products: ["transactions"] });
  });
});

describe("completeLink", () => {
  test("stores the Connection and its Accounts, and the access token only in the secret store", async () => {
    const { connectionId, institutionName } = await link();
    expect(institutionName).toBe("First Platypus Bank");
    expect(secrets.map.get(accessTokenSecret(connectionId))).toBe(ACCESS_TOKEN);

    const [conn] = await listConnections(db);
    expect(conn).toMatchObject({ institutionId: "ins_109508", kind: "bank", removedAt: null });
    expect(conn.accounts.map((a) => [a.name, a.mask, a.currentBalance, a.availableBalance])).toEqual([
      ["Plaid Checking", "0000", "110.0000", "100.0000"],
      ["Plaid Credit Card", "3333", "410.0000", null],
    ]);

    const everything = JSON.stringify([
      await db.select().from(connections),
      await db.select().from(accounts),
      await db.select().from(plaidPayloads),
      await db.select().from(appSettings),
    ]);
    expect(everything).not.toContain(ACCESS_TOKEN);
    expect((await db.select().from(plaidPayloads)).map((p) => p.endpoint)).toEqual(["/item/get", "/accounts/get"]);
  });

  test("refuses an unknown link token without exchanging", async () => {
    await expect(
      completeLink(deps, { linkToken: "link-forged", publicToken: "public-x", institutionId: null }),
    ).rejects.toThrow(ConnectionError);
    expect(plaid.item.exchangePublicToken).not.toHaveBeenCalled();
  });

  test("a link token works only once", async () => {
    const linkToken = await startLink(deps, "bank");
    await completeLink(deps, { linkToken, publicToken: "p1", institutionId: "ins_1" });
    await expect(completeLink(deps, { linkToken, publicToken: "p2", institutionId: "ins_2" })).rejects.toThrow("expired");
  });

  test("refuses an expired link token", async () => {
    const t0 = new Date("2026-11-28T12:00:00Z");
    const linkToken = await startLink({ ...deps, now: () => t0 }, "bank");
    const later = new Date(t0.getTime() + 31 * 60 * 1000);
    await expect(
      completeLink({ ...deps, now: () => later }, { linkToken, publicToken: "p", institutionId: null }),
    ).rejects.toThrow("expired");
  });

  test("records which Plaid environment each Connection belongs to", async () => {
    await link();
    const linkToken = await startLink({ ...deps, env: "production" }, "bank");
    await completeLink({ ...deps, env: "production" }, { linkToken, publicToken: "p", institutionId: "ins_109508" });
    expect((await listConnections(db)).map((c) => c.plaidEnv)).toEqual(["sandbox", "production"]);
  });

  test("refuses a duplicate Institution before using up a Connection", async () => {
    await link("ins_109508");
    plaid.item.exchangePublicToken.mockClear();
    await expect(link("ins_109508")).rejects.toThrow("already connected");
    expect(plaid.item.exchangePublicToken).not.toHaveBeenCalled();
  });

  test("if saving fails, removes the Item and leaves no token or row behind", async () => {
    plaid.item.get.mockRejectedValueOnce(plaidError("INTERNAL_SERVER_ERROR"));
    await expect(link()).rejects.toThrow(ConnectionError);
    expect(plaid.item.remove).toHaveBeenCalledWith({ access_token: ACCESS_TOKEN });
    expect(secrets.map.size).toBe(0);
    expect(await db.select().from(connections)).toHaveLength(0);
  });

  test("if only the Accounts fetch fails, keeps the Connection and reports it", async () => {
    plaid.accounts.get.mockRejectedValueOnce(plaidError("PRODUCT_NOT_READY"));
    const result = await link();
    expect(result.accountsError).toContain("PRODUCT_NOT_READY");
    expect(plaid.item.remove).not.toHaveBeenCalled();
    expect(await listConnections(db)).toHaveLength(1);
  });

  test("Plaid errors never carry the request or secret", async () => {
    plaid.item.exchangePublicToken.mockRejectedValueOnce(plaidError("INVALID_PUBLIC_TOKEN"));
    const linkToken = await startLink(deps, "bank");
    const err = await completeLink(deps, { linkToken, publicToken: "p", institutionId: null }).catch((e) => e);
    expect(err).toBeInstanceOf(ConnectionError);
    expect(err.message).toBe("msg INVALID_PUBLIC_TOKEN [INVALID_PUBLIC_TOKEN]");
  });
});

describe("removeConnection", () => {
  test("removes the Item, deletes the token, and keeps the history marked removed", async () => {
    const { connectionId } = await link();
    expect(await removeConnection(deps, connectionId)).toBe("First Platypus Bank");
    expect(plaid.item.remove).toHaveBeenCalledWith({ access_token: ACCESS_TOKEN });
    expect(secrets.map.size).toBe(0);
    expect(await listConnections(db)).toHaveLength(0);
    const [row] = await db.select().from(connections);
    expect(row.removedAt).toBeInstanceOf(Date);
    expect(await db.select().from(accounts)).toHaveLength(2);
  });

  test("still removes when Plaid no longer knows the Item", async () => {
    const { connectionId } = await link();
    plaid.item.remove.mockRejectedValueOnce(plaidError("ITEM_NOT_FOUND"));
    await removeConnection(deps, connectionId);
    expect(await listConnections(db)).toHaveLength(0);
  });

  test("stops if Plaid fails for another reason, so a live Item is never forgotten", async () => {
    const { connectionId } = await link();
    plaid.item.remove.mockRejectedValueOnce(plaidError("INTERNAL_SERVER_ERROR"));
    await expect(removeConnection(deps, connectionId)).rejects.toThrow("INTERNAL_SERVER_ERROR");
    expect(await listConnections(db)).toHaveLength(1);
    expect(secrets.map.size).toBe(1);
  });

  test("refuses to remove a Connection from the other environment", async () => {
    const { connectionId } = await link();
    await expect(removeConnection({ ...deps, env: "production" }, connectionId)).rejects.toThrow(
      "Set PLAID_ENV=sandbox",
    );
    expect(plaid.item.remove).not.toHaveBeenCalled();
  });

  test("a removed Institution can be linked again", async () => {
    const { connectionId } = await link("ins_109508");
    await removeConnection(deps, connectionId);
    await expect(link("ins_109508")).resolves.toMatchObject({ institutionName: "First Platypus Bank" });
  });
});
