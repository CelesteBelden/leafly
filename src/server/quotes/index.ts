/**
 * Fresh quotes for Proposals (docs/plan.md, Proposals). One interface, so a cloud version or
 * another provider (Tiingo, say) is a swap. Locally: Finnhub's free plan, with the key in
 * FINNHUB_API_KEY in .env.local.
 */

/** What a quote needs to know about a Security. */
export type Quotable = { tickerSymbol: string | null; type: string | null; closePrice: string | null; closePriceAsOf: string | null };

export type Quote = {
  price: number;
  /** "finnhub" for a real-time quote; "close" for Plaid's last end-of-day price. */
  source: "finnhub" | "close";
  /** When Leafly took the quote. */
  takenAt: Date;
  /** For a "close" quote, the trading day it closed. */
  asOf: string | null;
};

export interface QuoteProvider {
  /** A quote, or null when none can be had (no Ticker symbol, unknown symbol, no key). */
  quote(s: Quotable, now?: Date): Promise<Quote | null>;
}

/** A problem reaching the quote service, shown to the owner as-is. */
export class QuoteError extends Error {}

const close = (s: Quotable, now: Date): Quote | null =>
  s.closePrice === null ? null : { price: Number(s.closePrice), source: "close", takenAt: now, asOf: s.closePriceAsOf };

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Mutual funds trade once a day at their end-of-day price, so they always use Plaid's close.
 * Stocks and ETFs get a Finnhub quote. Without a key, sandbox falls back to Plaid's close
 * (labelled "close"); production gets no quote rather than a stale one.
 */
export function quoteProvider(opts: { apiKey?: string; plaidEnv: string; fetch?: Fetch }): QuoteProvider {
  const fetchFn: Fetch = opts.fetch ?? ((url, init) => fetch(url, init));
  return {
    async quote(s, now = new Date()) {
      if (s.type === "mutual fund") return close(s, now);
      if (!opts.apiKey) return opts.plaidEnv === "sandbox" ? close(s, now) : null;
      if (!s.tickerSymbol) return null;
      // The key goes in a header, so it never appears in a URL or a log.
      const res = await fetchFn(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(s.tickerSymbol)}`, {
        headers: { "X-Finnhub-Token": opts.apiKey },
        signal: AbortSignal.timeout(10_000),
      }).catch(() => {
        throw new QuoteError("Couldn't reach Finnhub for a quote. Check the internet connection and try again.");
      });
      if (res.status === 429) throw new QuoteError("Finnhub's limit of 60 quotes a minute was reached. Try again in a minute.");
      if (res.status === 401 || res.status === 403) throw new QuoteError("Finnhub refused the key in FINNHUB_API_KEY. Check it in .env.local.");
      if (!res.ok) throw new QuoteError(`Finnhub answered ${res.status} for ${s.tickerSymbol}.`);
      const body = (await res.json()) as { c?: number; t?: number };
      // Finnhub answers an unknown symbol with zeros rather than an error.
      if (!body.c) return null;
      return { price: body.c, source: "finnhub", takenAt: now, asOf: null };
    },
  };
}

export function getQuoteProvider(): QuoteProvider {
  return quoteProvider({ apiKey: process.env.FINNHUB_API_KEY || undefined, plaidEnv: process.env.PLAID_ENV ?? "sandbox" });
}
