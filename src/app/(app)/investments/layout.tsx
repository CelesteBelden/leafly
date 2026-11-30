import { Tabs } from "@/components/tabs";

/** Investments: tabs across the top, each tab its own page. The tabs show even before any Holdings sync. */
export default function InvestmentsLayout({ children }: LayoutProps<"/investments">) {
  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-3xl font-semibold">Investments</h1>
      <Tabs
        label="Investments"
        tabs={[
          { href: "/investments", label: "Overview", exact: true },
          { href: "/investments/funds", label: "Funds" },
          { href: "/investments/strategies", label: "Strategies" },
          { href: "/investments/policy", label: "IPS" },
        ]}
      />
      {children}
    </div>
  );
}
