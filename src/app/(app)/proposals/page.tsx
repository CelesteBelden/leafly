import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Term } from "@/components/glossary/term";
import { scopeLabel, when } from "@/components/proposals/format";
import { getDb } from "@/server/db";
import { plaidEnv } from "@/server/plaid/client";
import { effectiveStatus, listProposals } from "@/server/proposals";

export default function ProposalsPage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-3xl font-semibold">
        <Term name="Proposal">Proposals</Term>
      </h1>
      <p className="max-w-2xl text-zinc-600 dark:text-zinc-400">
        Claude drafts each Proposal; Leafly prices it from a fresh quote and checks it against your IPS and cash. Generate one from the{" "}
        <Link href="/investments" className="text-emerald-700 underline dark:text-emerald-400">
          Investments tab
        </Link>
        .
      </p>
      <Suspense fallback={<p className="text-zinc-500">Loading Proposals…</p>}>
        <List />
      </Suspense>
    </div>
  );
}

async function List() {
  await connection();
  const list = await listProposals(await getDb(), plaidEnv());
  if (list.length === 0) return <p className="text-zinc-600 dark:text-zinc-400">No Proposals yet.</p>;
  const now = new Date();
  return (
    <ul className="flex flex-col divide-y divide-zinc-200 dark:divide-zinc-800">
      {list.map((p) => (
        <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-2 py-3">
          <Link href={`/proposals/${p.id}`} className="font-medium hover:underline">
            {scopeLabel(p.scope)}
          </Link>
          <span className="text-sm text-zinc-600 dark:text-zinc-400">
            {p.kind === "actionable" ? "Actionable" : "Educational"} · {effectiveStatus(p, now)} · {when(p.createdAt)}
          </span>
        </li>
      ))}
    </ul>
  );
}
