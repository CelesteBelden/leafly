"use client";

import { useState, useTransition } from "react";
import { approveProposalAction, rejectProposalAction } from "@/app/(app)/proposals/actions";
import { PinForm } from "@/components/pin/pin-form";

/** Approval (with the PIN) for an Actionable proposal, and Reject for any that's still proposed. */
export function DecideProposal({ id, canApprove }: { id: number; canApprove: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  return (
    <div className="flex max-w-md flex-col gap-4 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      {canApprove && (
        <>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Approving turns each trade into an Order ticket for you to place at Fidelity. Leafly never places Orders itself.
          </p>
          <PinForm action={approveProposalAction} submitLabel="Approve">
            <input type="hidden" name="proposalId" value={id} />
          </PinForm>
        </>
      )}
      <button
        type="button"
        disabled={pending}
        onClick={() => start(async () => setError((await rejectProposalAction(id)).error))}
        className="self-start rounded-md border border-zinc-300 px-3 py-1 text-sm hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
      >
        Reject
      </button>
      {error && <p className="text-sm text-red-700 dark:text-red-400">{error}</p>}
    </div>
  );
}
