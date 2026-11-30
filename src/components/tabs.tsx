"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type Tab = {
  href: string;
  label: string;
  /** Current only on this exact path, not the pages under it, as for an Overview tab. */
  exact?: boolean;
};

/** Tabs across the top of a section, such as Settings or Investments; each tab is its own page. */
export function Tabs({ label, tabs }: { label: string; tabs: Tab[] }) {
  const path = usePathname();
  return (
    <nav aria-label={label} className="flex flex-wrap gap-x-6 gap-y-2 border-b border-zinc-200 text-sm dark:border-zinc-800">
      {tabs.map((t) => {
        const current = path === t.href || (!t.exact && path.startsWith(`${t.href}/`));
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={current ? "page" : undefined}
            className={
              current
                ? "-mb-px border-b-2 border-emerald-700 pb-2 font-medium text-emerald-800 dark:border-emerald-400 dark:text-emerald-300"
                : "-mb-px border-b-2 border-transparent pb-2 text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
            }
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
