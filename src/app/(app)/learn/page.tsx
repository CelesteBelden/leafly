import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Term } from "@/components/glossary/term";
import { getDb } from "@/server/db";
import { allTerms, termSlug } from "@/server/glossary";
import { levels, passedTerms } from "@/server/learning";

export default function LearnPage() {
  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold">Learn</h1>
        <p className="max-w-2xl text-zinc-600 dark:text-zinc-400">
          Every term in Leafly has a Lesson built from your own numbers. Passing a Lesson&apos;s{" "}
          <Term name="Knowledge check" /> (two of three right) raises your <Term name="Level" /> in its topic. Levels only
          track what you&apos;ve learned: every part of Leafly works whatever your Level.
        </p>
      </header>
      <Suspense fallback={<p className="text-zinc-500">Loading your Levels…</p>}>
        <Topics />
      </Suspense>
    </div>
  );
}

async function Topics() {
  await connection();
  const topics = levels(allTerms(), await passedTerms(await getDb()));
  return (
    <div className="grid gap-6 sm:grid-cols-2">
      {topics.map((t) => (
        <section key={t.topic} className="flex flex-col gap-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold">{t.topic}</h2>
            <span className="text-sm font-medium text-emerald-700 dark:text-emerald-400">Level {t.level}</span>
          </div>
          <div>
            <div className="h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800" aria-hidden>
              <div className="h-full rounded-full bg-emerald-600" style={{ width: `${(t.level / t.terms.length) * 100}%` }} />
            </div>
            <p className="mt-1 text-xs text-zinc-500">
              {t.level} of {t.terms.length} Knowledge checks passed
            </p>
          </div>
          <ul className="flex flex-wrap gap-1.5 text-sm">
            {t.terms.map((x) => (
              <li key={x.term}>
                <Link
                  href={`/learn/${termSlug(x.term)}`}
                  className={`inline-block rounded-full border px-2.5 py-0.5 hover:bg-zinc-100 dark:hover:bg-zinc-900 ${x.passed ? "border-emerald-600 text-emerald-800 dark:text-emerald-300" : "border-zinc-300 dark:border-zinc-700"}`}
                >
                  {x.passed && <span aria-label="passed">✓ </span>}
                  {x.term}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
