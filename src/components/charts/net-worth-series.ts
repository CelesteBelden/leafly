import type { NetWorthPoint } from "@/server/net-worth";

export type NetWorthKey = keyof Omit<NetWorthPoint, "date" | "netWorth">;

/**
 * The Net worth chart's series. Fixed slots, so a type keeps its colour whether or not others
 * are present. Assets stack above zero, what's owed below. Shared by the chart and its table.
 */
export const NET_WORTH_SERIES: { key: NetWorthKey; name: string; color: string; owed: boolean }[] = [
  { key: "cash", name: "Cash", color: "var(--viz-series)", owed: false },
  { key: "investments", name: "Investments", color: "var(--viz-2)", owed: false },
  { key: "otherAssets", name: "Other assets", color: "var(--viz-3)", owed: false },
  { key: "creditCards", name: "Credit cards", color: "var(--viz-4)", owed: true },
  { key: "loans", name: "Loans", color: "var(--viz-5)", owed: true },
];
