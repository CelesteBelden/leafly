import { afterAll, beforeAll, expect, test } from "vitest";
import { openDb, type Db } from "./db";
import { accounts, connections, investmentTransactions, proposals, proposalTrades, securities } from "./db/schema";
import { getProposal } from "./proposals";
import { reconcile } from "./reconciliation";

let db: Db;
let close: () => Promise<void>;
const C = "00000000-0000-4000-8000-000000000001";
// Approved Monday 30 November 2026, 10am in New York.
const approvedAt = new Date("2026-11-30T15:00:00Z");

beforeAll(async () => {
  ({ db, close } = await openDb());
  await db.insert(connections).values({ id: C, plaidItemId: "i", institutionId: "ins", institutionName: "Fidelity", kind: "investment" });
  await db.insert(accounts).values({ id: "k", connectionId: C, name: "401k", type: "investment" });
  await db.insert(securities).values([
    { id: "bnd", tickerSymbol: "BND", type: "etf" },
    { id: "sbsi", tickerSymbol: "SBSI", type: "equity" },
  ]);
});
afterAll(() => close());

async function approved(trades: { ticker: string; action: string; quantity: string }[]) {
  const [p] = await db
    .insert(proposals)
    .values({ plaidEnv: "sandbox", scope: "portfolio", kind: "actionable", status: "approved", summary: "", ipsCitations: [], checks: [], expiresAt: approvedAt, decidedAt: approvedAt })
    .returning();
  await db.insert(proposalTrades).values(
    trades.map((t) => ({ proposalId: p.id, accountId: "k", tickerSymbol: t.ticker, securityType: "etf", action: t.action, quantity: t.quantity, orderType: "limit", reason: "" })),
  );
  return p.id;
}
const fill = (id: string, securityId: string, type: string, quantity: string, date: string) =>
  db.insert(investmentTransactions).values({ id, connectionId: C, accountId: "k", securityId, type, quantity, date, price: "70.1" });

test("Order tickets match Fills on or after the Approval; the Proposal is filled once all match", async () => {
  const id = await approved([
    { ticker: "BND", action: "buy", quantity: "30" },
    { ticker: "SBSI", action: "sell", quantity: "50" },
  ]);
  await fill("old-buy", "bnd", "buy", "30", "2026-11-27"); // before the Approval
  await fill("wrong-size", "bnd", "buy", "3", "2026-11-30");
  await fill("bnd-buy", "bnd", "buy", "29.8", "2026-11-30"); // a fractional difference still matches

  expect(await reconcile(db, "sandbox", new Date("2026-12-01T15:00:00Z"))).toEqual({ filled: 0, unmatched: 0 });
  let p = (await getProposal(db, "sandbox", id))!;
  expect(p.status).toBe("approved");
  expect(p.trades.map((t) => [t.tickerSymbol, t.fillTransactionId, t.fillDate])).toEqual([["BND", "bnd-buy", "2026-11-30"], ["SBSI", null, null]]);

  // Three trading days after Monday is Thursday; on Friday the SBSI sell still hasn't filled.
  expect(await reconcile(db, "sandbox", new Date("2026-12-03T22:00:00Z"))).toEqual({ filled: 0, unmatched: 0 });
  expect(await reconcile(db, "sandbox", new Date("2026-12-04T15:00:00Z"))).toEqual({ filled: 0, unmatched: 1 });
  expect((await getProposal(db, "sandbox", id))?.status).toBe("unmatched");

  // Plaid reports a sell's quantity as negative. A late Fill still turns it filled.
  await fill("sbsi-sell", "sbsi", "sell", "-50", "2026-12-04");
  expect(await reconcile(db, "sandbox", new Date("2026-12-07T15:00:00Z"))).toEqual({ filled: 1, unmatched: 0 });
  p = (await getProposal(db, "sandbox", id))!;
  expect(p.status).toBe("filled");
  expect(p.trades[1].fillPrice).toBe("70.100000");
});

test("a Fill matches only one Order ticket", async () => {
  const a = await approved([{ ticker: "BND", action: "buy", quantity: "5" }]);
  const b = await approved([{ ticker: "BND", action: "buy", quantity: "5" }]);
  await fill("one-fill", "bnd", "buy", "5", "2026-12-01");
  await reconcile(db, "sandbox", new Date("2026-12-01T22:00:00Z"));
  const statuses = [(await getProposal(db, "sandbox", a))!.status, (await getProposal(db, "sandbox", b))!.status];
  expect(statuses.sort()).toEqual(["approved", "filled"]);
});
