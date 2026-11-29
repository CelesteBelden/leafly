"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { generateProposalAction, type GenerateState } from "@/app/(app)/proposals/actions";

/** Generate proposal (one Asset class) or Rebalance whole portfolio: Claude drafts, Leafly checks. */
export function GenerateProposal({ scope, label }: { scope: string; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [state, setState] = useState<GenerateState>({ status: "idle" });
  const go = () =>
    start(async () => {
      const r = await generateProposalAction(scope);
      setState(r);
      if (r.status === "ok") router.push(`/proposals/${r.id}`);
    });
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={go}
        disabled={pending}
        className="rounded-md border border-emerald-700 px-3 py-1 text-sm font-normal text-emerald-800 hover:bg-emerald-50 disabled:opacity-60 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
      >
        {pending ? "Claude is drafting…" : label}
      </button>
      <span aria-live="polite" className="text-xs font-normal text-zinc-600 dark:text-zinc-400">
        {pending ? "Claude reads your Portfolio and IPS, then Leafly checks and prices each trade. It takes a minute or two." : state.status === "error" ? <span className="text-red-700 dark:text-red-400">{state.message}</span> : null}
      </span>
    </span>
  );
}
