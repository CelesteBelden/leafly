"use client";

import { useState } from "react";
import { completeReauthAction, startReauthAction, type CompleteLinkResult } from "@/app/(app)/connections/actions";
import { buttonClass } from "@/components/pin/form-status";
import { PlaidLinkLauncher } from "./plaid-link-launcher";

type Props = {
  connectionId: string;
  institutionName: string;
  health: string;
  lastError: string | null;
  consecutiveFailures: number;
  /** ISO date, when the Institution's consent runs out. */
  consentExpiresAt: string | null;
  /** True when that's within two weeks (worked out on the server). */
  consentExpiresSoon: boolean;
};

/** Shows a Connection's problems, if any, with Re-authentication when it's the fix. */
export function ConnectionHealth(p: Props) {
  const [linkToken, setLinkToken] = useState<string | null>(null);
  const [result, setResult] = useState<CompleteLinkResult | null>(null);
  const [starting, setStarting] = useState(false);

  const expiresSoon = p.consentExpiresSoon;
  const needsLogin = p.health === "login_required";
  if (!needsLogin && !expiresSoon && !p.lastError && !result) return null;

  const start = async () => {
    setStarting(true);
    setResult(null);
    const r = await startReauthAction(p.connectionId);
    setStarting(false);
    if (r.ok) setLinkToken(r.linkToken);
    else setResult({ ok: false, message: r.message });
  };

  const tone = needsLogin || p.health === "failing" ? "red" : "amber";
  return (
    <div
      role={needsLogin ? "alert" : "status"}
      className={
        tone === "red"
          ? "flex flex-col gap-2 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-200"
          : "flex flex-col gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
      }
    >
      {needsLogin && (
        <p>
          <strong>Needs Re-authentication.</strong> {p.institutionName} stopped sharing data until you log in again.
          {p.lastError && <span className="block text-xs opacity-80">{p.lastError}</span>}
        </p>
      )}
      {!needsLogin && p.lastError && (
        <p>
          <strong>Last Sync failed{p.consecutiveFailures > 1 ? ` (${p.consecutiveFailures} times in a row)` : ""}.</strong>{" "}
          {p.lastError}
        </p>
      )}
      {!needsLogin && expiresSoon && p.consentExpiresAt && (
        <p>
          <strong>Access expires {new Date(p.consentExpiresAt).toLocaleDateString()}.</strong> Re-authenticate to renew it.
        </p>
      )}
      {(needsLogin || expiresSoon) && !linkToken && (
        <button type="button" onClick={start} disabled={starting} className={buttonClass}>
          {starting ? "Opening Plaid Link…" : "Re-authenticate"}
        </button>
      )}
      {linkToken && (
        <PlaidLinkLauncher
          key={linkToken}
          token={linkToken}
          savingLabel="Reconnecting…"
          complete={() => completeReauthAction(linkToken)}
          onFinished={(r) => {
            setLinkToken(null);
            setResult(r);
          }}
        />
      )}
      {result && <p className="text-sm">{result.message}</p>}
    </div>
  );
}
