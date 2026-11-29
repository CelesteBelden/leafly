"use client";

import { useState } from "react";
import { completeLinkAction, startLinkAction, type CompleteLinkResult } from "@/app/(app)/connections/actions";
import { PinForm } from "@/components/pin/pin-form";
import { PlaidLinkLauncher } from "./plaid-link-launcher";

/** Adds a Connection: choose its kind, enter the PIN, then complete Plaid Link. */
export function AddConnection() {
  const [linkToken, setLinkToken] = useState<string | null>(null);
  const [result, setResult] = useState<CompleteLinkResult | null>(null);

  return (
    <div className="flex flex-col gap-4">
      <PinForm
        action={startLinkAction}
        submitLabel="Add Connection"
        quietOnDone
        onDone={(data) => {
          setResult(null);
          setLinkToken(data?.linkToken ?? null);
        }}
      >
        <fieldset className="flex flex-col gap-2 text-sm">
          <legend className="mb-1 font-medium">What are you connecting?</legend>
          <label className="flex items-center gap-2">
            <input type="radio" name="kind" value="bank" defaultChecked /> Bank or credit card (checking,
            savings, cards)
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="kind" value="investment" /> Investments (brokerage, 401(k), HSA)
          </label>
        </fieldset>
      </PinForm>
      {linkToken && (
        <PlaidLinkLauncher
          key={linkToken}
          token={linkToken}
          complete={(publicToken, institutionId) => completeLinkAction(linkToken, publicToken, institutionId)}
          onFinished={(r) => {
            setLinkToken(null);
            setResult(r);
          }}
        />
      )}
      {result && (
        <p
          role={result.ok ? "status" : "alert"}
          className={result.ok ? "text-sm text-emerald-700 dark:text-emerald-400" : "text-sm text-red-700 dark:text-red-400"}
        >
          {result.message}
        </p>
      )}
    </div>
  );
}
