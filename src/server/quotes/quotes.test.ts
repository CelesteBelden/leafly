import { expect, test } from "vitest";
import { addTradingDays, endOfNextTradingDay, isTradingDay, marketClose } from "../trading-days";
import { quoteProvider, type Quotable } from ".";

const now = new Date("2026-11-30T15:00:00Z");
const etf: Quotable = { tickerSymbol: "VTI", type: "etf", closePrice: "250.5", closePriceAsOf: "2026-11-27" };
const fund: Quotable = { tickerSymbol: "DBLTX", type: "mutual fund", closePrice: "9.12", closePriceAsOf: "2026-11-27" };

test("stocks and ETFs get a Finnhub quote, with the key in a header and never the URL", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const p = quoteProvider({
    apiKey: "secret-key",
    plaidEnv: "production",
    fetch: async (url, init) => (calls.push({ url, init }), Response.json({ c: 251.3, t: 1 })),
  });
  expect(await p.quote(etf, now)).toEqual({ price: 251.3, source: "finnhub", takenAt: now, asOf: null });
  expect(calls[0].url).toBe("https://finnhub.io/api/v1/quote?symbol=VTI");
  expect(calls[0].url).not.toContain("secret-key");
  expect((calls[0].init.headers as Record<string, string>)["X-Finnhub-Token"]).toBe("secret-key");
});

test("mutual funds use their end-of-day price; unknown symbols and limits are handled", async () => {
  const unknown = quoteProvider({ apiKey: "k", plaidEnv: "production", fetch: async () => Response.json({ c: 0 }) });
  expect(await unknown.quote(fund, now)).toEqual({ price: 9.12, source: "close", takenAt: now, asOf: "2026-11-27" });
  expect(await unknown.quote(etf, now)).toBeNull();
  expect(await unknown.quote({ ...etf, tickerSymbol: null }, now)).toBeNull();
  const limited = quoteProvider({ apiKey: "k", plaidEnv: "production", fetch: async () => new Response("", { status: 429 }) });
  await expect(limited.quote(etf, now)).rejects.toThrow(/60 quotes a minute/);
});

test("without a key, sandbox uses the labelled close and production has no quote", async () => {
  expect(await quoteProvider({ plaidEnv: "sandbox" }).quote(etf, now)).toMatchObject({ price: 250.5, source: "close", asOf: "2026-11-27" });
  expect(await quoteProvider({ plaidEnv: "production" }).quote(etf, now)).toBeNull();
});

test("trading days skip weekends and NYSE holidays", () => {
  expect(isTradingDay("2026-11-26")).toBe(false); // Thanksgiving
  expect(isTradingDay("2026-11-28")).toBe(false); // Saturday
  expect(addTradingDays("2026-11-25", 1)).toBe("2026-11-27");
  expect(addTradingDays("2026-12-23", 3)).toBe("2026-12-29"); // past Christmas and a weekend
});

test("a Proposal expires at the close of the next trading day, in New York time", () => {
  expect(marketClose("2026-07-01").toISOString()).toBe("2026-07-01T20:00:00.000Z"); // EDT
  expect(marketClose("2026-12-01").toISOString()).toBe("2026-12-01T21:00:00.000Z"); // EST
  // Monday 30 November, 7am in Seattle: expires Tuesday's close.
  expect(endOfNextTradingDay(now).toISOString()).toBe("2026-12-01T21:00:00.000Z");
  // Friday afternoon in Seattle is still Friday in New York: Monday's close.
  expect(endOfNextTradingDay(new Date("2026-12-04T23:00:00Z")).toISOString()).toBe("2026-12-07T21:00:00.000Z");
  // Late Friday in Seattle is Saturday in New York: the next trading day after Saturday is Monday.
  expect(endOfNextTradingDay(new Date("2026-12-05T06:00:00Z")).toISOString()).toBe("2026-12-07T21:00:00.000Z");
});
