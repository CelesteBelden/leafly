import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { Suspense } from "react";
import { PlaidEnvBadge } from "@/components/connections/plaid-env-notice";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Leafly",
  description: "Personal finance, analysed and explained",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <header className="border-b border-zinc-200 dark:border-zinc-800">
          <nav className="mx-auto flex w-full max-w-page flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 text-sm">
            <Link href="/" className="text-base font-semibold text-emerald-700 dark:text-emerald-400">
              Leafly
            </Link>
            <Link href="/" className="hover:underline">Dashboard</Link>
            <Link href="/transactions" className="hover:underline">Transactions</Link>
            <Link href="/spending" className="hover:underline">Spending</Link>
            <Link href="/recurring" className="hover:underline">Recurring</Link>
            <Link href="/goals" className="hover:underline">Goals</Link>
            <Link href="/investments" className="hover:underline">Investments</Link>
            <Link href="/proposals" className="hover:underline">Proposals</Link>
            <Link href="/connections" className="hover:underline">Connections</Link>
            <Link href="/learn" className="hover:underline">Learn</Link>
            <span className="ml-auto">
              <Suspense fallback={null}>
                <PlaidEnvBadge />
              </Suspense>
            </span>
            <Link href="/settings" className="hover:underline">Settings</Link>
          </nav>
        </header>
        <main className="mx-auto flex w-full max-w-page flex-1 flex-col px-4 py-10">{children}</main>
        <footer className="mx-auto w-full max-w-page px-4 py-6 text-xs text-zinc-500">
          Not financial advice. Leafly is a personal learning and analysis tool.
        </footer>
      </body>
    </html>
  );
}
