"use client";

import { useActionState, useState, useTransition } from "react";
import { confirmFundAction, lookUpFundsAction, saveFundAction, type FundFormState } from "@/app/(app)/investments/actions";
import { ASSET_CLASSES, assetClassSlug, type Allocation } from "@/server/asset-classes";

const button = "rounded-md border border-zinc-300 px-3 py-1 text-sm hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800";
const idle: FundFormState = { status: "idle" };

function Status({ state }: { state: FundFormState }) {
  if (!state.message) return null;
  return (
    <p aria-live="polite" className={`text-sm ${state.status === "error" ? "text-red-700 dark:text-red-400" : "text-zinc-600 dark:text-zinc-400"}`}>
      {state.message}
    </p>
  );
}

/** Asks Claude to look up every Fund that isn't confirmed yet. */
export function LookUpFunds({ count }: { count: number }) {
  const [pending, start] = useTransition();
  const [state, setState] = useState(idle);
  return (
    <div className="flex flex-col items-start gap-2">
      <button type="button" disabled={pending || count === 0} onClick={() => start(async () => setState(await lookUpFundsAction()))} className={button}>
        {pending ? "Claude is reading factsheets…" : `Ask Claude to look up ${count} Fund${count === 1 ? "" : "s"}`}
      </button>
      {pending ? (
        <p aria-live="polite" className="text-sm text-zinc-600 dark:text-zinc-400">
          Claude searches the web using only each Fund&apos;s public name and Ticker symbol. It takes a minute or two.
        </p>
      ) : (
        <Status state={state} />
      )}
    </div>
  );
}

/** Confirm Claude's figures for one Fund, or enter your own. */
export function FundFactsEditor({
  securityId,
  allocation,
  expenseRatio,
  broadIndex,
  canConfirm,
}: {
  securityId: string;
  allocation: Allocation | null;
  expenseRatio: string | null;
  broadIndex: boolean;
  canConfirm: boolean;
}) {
  const [pending, start] = useTransition();
  const [confirmState, setConfirmState] = useState(idle);
  const [saveState, save, saving] = useActionState(saveFundAction, idle);
  const percent = (c: (typeof ASSET_CLASSES)[number]) => (allocation?.[c] ? String(Math.round(allocation[c] * 1000) / 10) : "");
  return (
    <div className="flex flex-col items-start gap-2">
      {canConfirm && (
        <button type="button" disabled={pending} onClick={() => start(async () => setConfirmState(await confirmFundAction(securityId)))} className={button}>
          Confirm
        </button>
      )}
      <Status state={confirmState} />
      <details className="text-sm">
        <summary className="cursor-pointer text-zinc-600 underline dark:text-zinc-400">{allocation ? "Edit" : "Enter it yourself"}</summary>
        <form action={save} className="mt-2 flex flex-col gap-2">
          <input type="hidden" name="securityId" value={securityId} />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {ASSET_CLASSES.map((c) => (
              <label key={c} className="flex flex-col gap-0.5 text-xs">
                {c} %
                <input name={`pct-${assetClassSlug(c)}`} type="number" min="0" max="100" step="0.1" defaultValue={percent(c)} className="w-24 rounded border border-zinc-300 bg-transparent px-2 py-1 text-sm dark:border-zinc-700" />
              </label>
            ))}
          </div>
          <label className="flex flex-col gap-0.5 text-xs">
            Expense ratio %
            <input name="expenseRatio" type="number" min="0" max="5" step="0.001" defaultValue={expenseRatio ?? ""} className="w-24 rounded border border-zinc-300 bg-transparent px-2 py-1 text-sm dark:border-zinc-700" />
          </label>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" name="broadIndex" value="1" defaultChecked={broadIndex} />
            Tracks a broad market index (such as a total-market or S&amp;P 500 index)
          </label>
          <button type="submit" disabled={saving} className={`${button} self-start`}>
            Save and confirm
          </button>
          <Status state={saveState} />
        </form>
      </details>
    </div>
  );
}
