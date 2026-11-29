/**
 * NYSE trading days, for Proposal expiry ("the end of the next trading day") and Unmatched
 * approvals ("no Fill within 3 trading days"). Dates are YYYY-MM-DD in New York.
 */

// shortcut: hard-coded NYSE holidays for 2026–2027, and early 1pm closes are ignored; extend the
// list (or fetch the exchange calendar) before 2028.
const HOLIDAYS = new Set([
  "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
  "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
]);

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export function isTradingDay(d: string): boolean {
  const day = new Date(`${d}T12:00:00Z`).getUTCDay();
  return day !== 0 && day !== 6 && !HOLIDAYS.has(d);
}

/** The trading day `n` trading days after `d` (n ≥ 1). */
export function addTradingDays(d: string, n: number): string {
  let out = d;
  for (let left = n; left > 0; ) {
    out = addDays(out, 1);
    if (isTradingDay(out)) left--;
  }
  return out;
}

/** Today's date in New York. */
export function newYorkDate(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** 4pm in New York on a date, as an instant (EST or EDT, whichever applies that day). */
export function marketClose(d: string): Date {
  for (const utcHour of [20, 21]) {
    const t = new Date(`${d}T${utcHour}:00:00Z`);
    const hour = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(t);
    if (hour === "16") return t;
  }
  throw new Error(`No 4pm in New York on ${d}`);
}

/** When a Proposal made at `now` expires: the close of the next trading day after today. */
export function endOfNextTradingDay(now: Date): Date {
  return marketClose(addTradingDays(newYorkDate(now), 1));
}
