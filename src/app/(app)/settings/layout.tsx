import { SettingsTabs } from "@/components/settings/settings-tabs";

/** Settings: tabs across the top, each tab its own page. /settings opens the first (next.config.ts). */
export default function SettingsLayout({ children }: LayoutProps<"/settings">) {
  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-3xl font-semibold">Settings</h1>
      <SettingsTabs />
      {children}
    </div>
  );
}
