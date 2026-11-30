import Link from "next/link";
import type { ReactNode } from "react";
import { BubbleChart } from "@/components/charts/bubble-chart";
import { DonutChart, type Slice } from "@/components/charts/donut-chart";
import { NetWorthChart } from "@/components/charts/net-worth-chart";
import { NET_WORTH_SERIES } from "@/components/charts/net-worth-series";
import { TrendChart } from "@/components/charts/trend-chart";
import { Term } from "@/components/glossary/term";
import { AllocationDonut, HoldingBubbles } from "@/components/investments/portfolio-charts";
import { CategoryBubbles, MonthFlow } from "@/components/spending/month-charts";
import { Tile } from "@/components/tile";
import { formatMoneyTile, type BalanceSummary } from "@/server/balances";
import type { NetWorthPoint } from "@/server/net-worth";
import type { Portfolio } from "@/server/portfolio";
import { monthLabel, type MonthSummary } from "@/server/spending";

/** The Accounts a detail view breaks down, as the Dashboard already has them. */
export type DetailAccount = { name: string; mask: string | null; type: string; currentBalance: string | null };

const color = (key: (typeof NET_WORTH_SERIES)[number]["key"]) => NET_WORTH_SERIES.find((s) => s.key === key)!.color;

const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatMoneyTile(Math.abs(n))}`;
const longDay = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const accountName = (a: DetailAccount) => (a.mask ? `${a.name} ••${a.mask}` : a.name);
const balance = (a: DetailAccount) => Number(a.currentBalance ?? 0);

function Panel({ title, wide, children }: { title: ReactNode; wide?: boolean; children: ReactNode }) {
  return (
    <section className={`flex min-w-0 flex-col gap-3 ${wide ? "md:col-span-2" : ""}`}>
      <h3 className="text-lg font-semibold">{title}</h3>
      {children}
    </section>
  );
}

const Grid = ({ children }: { children: ReactNode }) => <div className="grid gap-x-10 gap-y-8 md:grid-cols-2">{children}</div>;
const Stats = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-2 gap-3 md:col-span-2 md:grid-cols-4">{children}</div>;
const Empty = ({ children }: { children: ReactNode }) => <p className="text-sm text-zinc-600 dark:text-zinc-400">{children}</p>;

/** Over-time charts need two days of snapshots. */
function Trend({ points, pick, name, color }: { points: NetWorthPoint[]; pick: (p: NetWorthPoint) => number; name: string; color: string }) {
  if (points.length < 2) return <Empty>Leafly records a snapshot after every Sync; the chart appears once there are two days.</Empty>;
  return <TrendChart points={points.map((p) => ({ date: p.date, value: pick(p) }))} name={name} color={color} />;
}

/** The latest snapshot on or before 30 days before the last one, if history goes back that far. */
function monthAgo(points: NetWorthPoint[]): NetWorthPoint | undefined {
  const last = points.at(-1);
  if (!last) return undefined;
  const cutoff = new Date(`${last.date}T00:00:00Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() - 30);
  const iso = cutoff.toISOString().slice(0, 10);
  return points.findLast((p) => p.date <= iso);
}

export function NetWorthDetail({ s, points }: { s: BalanceSummary; points: NetWorthPoint[] }) {
  const ago = monthAgo(points);
  const first = points[0];
  const last = points.at(-1);
  const slices: Slice[] = (["cash", "investments", "otherAssets"] as const)
    .map((k) => ({ name: NET_WORTH_SERIES.find((x) => x.key === k)!.name, value: s[k], color: color(k) }))
    .filter((x) => x.value > 0);
  return (
    <Grid>
      <Stats>
        <Tile label="Assets" value={formatMoneyTile(s.assets)} note="Everything you own" />
        <Tile label="Owed" value={formatMoneyTile(s.liabilities)} note="Credit cards and loans" />
        <Tile
          label="Last 30 days"
          value={ago && last ? signed(last.netWorth - ago.netWorth) : "—"}
          note={ago ? `Since ${longDay(ago.date)}` : "Needs 30 days of snapshots"}
        />
        <Tile
          label="Since Leafly started"
          value={first && last && points.length > 1 ? signed(last.netWorth - first.netWorth) : "—"}
          note={first ? `Since ${longDay(first.date)}` : "No snapshots yet"}
        />
      </Stats>
      <Panel title="Where your assets are">
        {slices.length ? <DonutChart slices={slices} total={s.assets} label="Assets" /> : <Empty>No assets on your linked Accounts.</Empty>}
      </Panel>
      <Panel title={<><Term name="Net worth" /> over time</>}>
        {points.length < 2 ? <Trend points={points} pick={(p) => p.netWorth} name="Net worth" color="var(--foreground)" /> : <NetWorthChart points={points} />}
      </Panel>
    </Grid>
  );
}

export function CashDetail({ accounts, points, month, today }: { accounts: DetailAccount[]; points: NetWorthPoint[]; month?: MonthSummary; today: string }) {
  const cash = accounts.filter((a) => a.type === "depository");
  const thisMonth = month?.month === today.slice(0, 7);
  const when = month ? (thisMonth ? `So far in ${monthLabel(month.month)}` : `In ${monthLabel(month.month)}`) : "";
  return (
    <Grid>
      {month && (
        <Stats>
          <Tile label="Income" value={formatMoneyTile(month.income)} note={when} />
          <Tile label="Spending" value={formatMoneyTile(month.spending)} note={when} />
          <Tile label={<Term name="Cash flow" />} value={signed(month.cashFlow)} note="Income minus spending" />
          <Tile
            label="Biggest Category"
            value={month.categories[0] ? formatMoneyTile(month.categories[0].amount) : "—"}
            note={month.categories[0]?.category ?? "No spending yet"}
          />
        </Stats>
      )}
      {month && (
        <Panel title={`Where the money went · ${when}`} wide>
          <MonthFlow month={month} />
        </Panel>
      )}
      <Panel title={<>Cash by <Term name="Account" /></>}>
        {cash.some((a) => balance(a) > 0) ? (
          <BubbleChart parts={cash.map((a) => ({ name: accountName(a), value: balance(a) }))} label="Account" height={260} />
        ) : (
          <Empty>No cash in your linked checking or savings Accounts.</Empty>
        )}
      </Panel>
      <Panel title={<>Spending by <Term name="Category" /></>}>
        {month ? (
          <>
            <p className="-mt-2 text-sm text-zinc-500">{when}. Each bubble opens that Category&apos;s Transactions.</p>
            <CategoryBubbles month={month} height={260} />
          </>
        ) : (
          <Empty>No spending recorded yet.</Empty>
        )}
      </Panel>
      <Panel title="Cash over time" wide>
        <Trend points={points} pick={(p) => p.cash} name="Cash" color={color("cash")} />
      </Panel>
    </Grid>
  );
}

export function InvestmentsDetail({ p, points }: { p: Portfolio; points: NetWorthPoint[] }) {
  return (
    <Grid>
      <Panel title={<Term name="Asset allocation" />}>
        <AllocationDonut p={p} />
      </Panel>
      <Panel title={<><Term name="Holding">Holdings</Term> by value</>}>
        <HoldingBubbles p={p} height={260} />
      </Panel>
      <Panel title="Investments over time" wide>
        <Trend points={points} pick={(q) => q.investments} name="Investments" color={color("investments")} />
      </Panel>
      <p className="text-sm md:col-span-2">
        <Link href="/investments" className="text-emerald-700 underline dark:text-emerald-400">
          Open Investments
        </Link>{" "}
        for Drift, Expense ratios and Concentration risk.
      </p>
    </Grid>
  );
}

export function OwedDetail({ s, accounts, points }: { s: BalanceSummary; accounts: DetailAccount[]; points: NetWorthPoint[] }) {
  const owed = accounts.filter((a) => (a.type === "credit" || a.type === "loan") && balance(a) > 0);
  return (
    <Grid>
      <Stats>
        <Tile label="Credit cards" value={formatMoneyTile(s.creditCards)} />
        <Tile label="Loans" value={formatMoneyTile(s.loans)} />
      </Stats>
      <Panel title={<>Owed by <Term name="Account" /></>}>
        {owed.length ? (
          <BubbleChart parts={owed.map((a) => ({ name: accountName(a), value: balance(a) }))} label="Account" height={260} />
        ) : (
          <Empty>You don&apos;t owe anything on your linked Accounts.</Empty>
        )}
      </Panel>
      <Panel title="Owed over time">
        <Trend points={points} pick={(q) => q.creditCards + q.loans} name="Owed" color={color("creditCards")} />
      </Panel>
    </Grid>
  );
}
