"use client";

import { useEffect, useRef, useState } from "react";
import { usePlaidLink } from "react-plaid-link";
import type { CompleteLinkResult } from "@/app/(app)/connections/actions";

/**
 * Opens Plaid Link as soon as it's ready, hands a successful result to `complete`, and
 * reports how it ended. Used for adding a Connection and for Re-authentication (update mode).
 */
export function PlaidLinkLauncher({
  token,
  complete,
  onFinished,
  savingLabel = "Saving the Connection…",
}: {
  token: string;
  complete: (publicToken: string, institutionId: string | null) => Promise<CompleteLinkResult>;
  onFinished: (r: CompleteLinkResult) => void;
  savingLabel?: string;
}) {
  const [busy, setBusy] = useState(false);
  const { open, ready } = usePlaidLink({
    token,
    onSuccess: async (publicToken, metadata) => {
      if (!publicToken) {
        onFinished({ ok: false, message: "Plaid Link finished without a result. Try again." });
        return;
      }
      setBusy(true);
      onFinished(await complete(publicToken, metadata.institution?.institution_id ?? null));
    },
    // Plaid calls either onSuccess or onExit for a session, never both.
    onExit: (error) =>
      onFinished({
        ok: false,
        message: error ? `Plaid Link closed: ${error.display_message ?? error.error_message}` : "Plaid Link was closed before finishing.",
      }),
  });
  // Once per link token: Next.js re-runs Effects when the owner returns to a kept-alive page.
  const opened = useRef(false);
  useEffect(() => {
    if (!ready || opened.current) return;
    opened.current = true;
    open();
  }, [ready, open]);
  return (
    <p role="status" className="text-sm text-zinc-600 dark:text-zinc-400">
      {busy ? savingLabel : "Plaid Link is open. If it didn't appear, allow pop-ups for this page."}
    </p>
  );
}
