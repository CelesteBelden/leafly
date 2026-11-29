export const scopeLabel = (scope: string) => (scope === "portfolio" ? "Rebalance whole portfolio" : scope);
export const when = (d: Date) => d.toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
