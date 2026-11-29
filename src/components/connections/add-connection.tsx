"use client";

import { useEffect, useState } from "react";
import { usePlaidLink } from "react-plaid-link";
import { completeLinkAction, startLinkAction, type CompleteLinkResult } from "@/app/(app)/connections/actions";
import { PinForm } from "@/components/pin/pin-form";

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

/** Opens Plaid Link as soon as it's ready, and reports how it ended. */
function PlaidLinkLauncher({ token, onFinished }: { token: string; onFinished: (r: CompleteLinkResult) => void }) {
  const [busy, setBusy] = useState(false);
  const { open, ready } = usePlaidLink({
    token,
    onSuccess: async (publicToken, metadata) => {
      if (!publicToken) {
        onFinished({ ok: false, message: "Plaid Link finished without a Connection. Try again." });
        return;
      }
      setBusy(true);
      onFinished(await completeLinkAction(token, publicToken, metadata.institution?.institution_id ?? null));
    },
    // Plaid calls either onSuccess or onExit for a session, never both.
    onExit: (error) =>
      onFinished({
        ok: false,
        message: error ? `Plaid Link closed: ${error.display_message ?? error.error_message}` : "Plaid Link was closed before finishing.",
      }),
  });
  useEffect(() => {
    if (ready) open();
  }, [ready, open]);
  return (
    <p role="status" className="text-sm text-zinc-600 dark:text-zinc-400">
      {busy ? "Saving the Connection…" : "Plaid Link is open. If it didn't appear, allow pop-ups for this page."}
    </p>
  );
}
