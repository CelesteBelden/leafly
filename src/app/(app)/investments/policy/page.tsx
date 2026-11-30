import { readFile } from "node:fs/promises";
import path from "node:path";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Term } from "@/components/glossary/term";
import { when } from "@/components/proposals/format";
import { RevisionEditor } from "@/components/policy/revision-editor";
import { getDb } from "@/server/db";
import { termSlug } from "@/server/glossary";
import { PolicySuggestion } from "@/components/policy/policy-suggestion";
import { listRevisions, pendingPolicySuggestion, readIpsText, withTargets } from "@/server/policy";
import { STRATEGIES } from "@/server/strategies";

export default function PolicyPage({ searchParams }: PageProps<"/investments/policy">) {
  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm">
        <Link href="/investments" className="text-emerald-700 underline dark:text-emerald-400">
          ← Investments
        </Link>
      </p>
      <h1 className="text-3xl font-semibold">
        <Term name="Policy revision" />
      </h1>
      <Suspense fallback={<p className="text-zinc-500">Loading your IPS…</p>}>
        <Policy searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Policy({ searchParams }: { searchParams: PageProps<"/investments/policy">["searchParams"] }) {
  await connection();
  const { strategy } = await searchParams;
  const current = await readIpsText();
  const start = current ?? (await readFile(path.join(process.cwd(), "data", "investment-policy.md.example"), "utf8"));
  const adopt = STRATEGIES.find((s) => termSlug(s.name) === strategy);
  const draft = adopt ? withTargets(start, adopt.allocation) : start;
  const db = await getDb();
  const [history, suggestion] = await Promise.all([listRevisions(db).then((h) => h.reverse()), pendingPolicySuggestion(db)]);
  return (
    <>
      {suggestion && <PolicySuggestion s={suggestion} />}
      <p className="max-w-2xl text-zinc-600 dark:text-zinc-400">
        {adopt ? (
          <>
            This draft adopts the <Term name={adopt.name} />
            &apos;s Asset allocation as your <Term name="Target allocation" />, keeping each Asset class&apos;s allowed drift. Review it,
            compare it with your current IPS, and save it with your PIN.
          </>
        ) : current ? (
          <>
            Change your <Term name="Investment Policy Statement (IPS)">IPS</Term>, compare it with the current version, and save it with
            your PIN. Every earlier version is kept below.
          </>
        ) : (
          <>
            You don&apos;t have an <Term name="Investment Policy Statement (IPS)">IPS</Term> yet. Work one out with Claude in the chat,
            which walks you through each part with your own numbers, or start from the example below: make it your own, then save it
            with your PIN.
          </>
        )}
      </p>
      <RevisionEditor draft={draft} />
      {history.length > 0 && (
        <section className="flex max-w-3xl flex-col gap-2">
          <h2 className="text-xl font-semibold">History</h2>
          <ul className="flex flex-col divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
            {history.map((r, i) => (
              <li key={r.id} className="py-2">
                <details>
                  <summary className="cursor-pointer">
                    {when(r.savedAt)}: {r.note}
                    {i === 0 && <span className="text-zinc-500"> (current)</span>}
                  </summary>
                  <pre className="mt-2 overflow-x-auto rounded-md border border-zinc-200 p-3 text-xs whitespace-pre-wrap dark:border-zinc-800">{r.text}</pre>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
