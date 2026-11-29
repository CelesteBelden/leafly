"use client";

import { useActionState } from "react";
import { setupPin } from "@/app/pin/actions";
import { PinInput } from "./pin-input";
import { buttonClass, FormStatus } from "./form-status";

/** First-run screen: choose the PIN before anything else is possible. */
export function PinSetup() {
  const [state, formAction, pending] = useActionState(setupPin, { status: "idle" });
  return (
    <section className="flex max-w-md flex-col gap-4">
      <h1 className="text-2xl font-semibold">Choose your PIN</h1>
      <p className="text-zinc-600 dark:text-zinc-400">
        Your six-digit PIN protects the actions that matter: approving a Proposal, changing
        your Investment Policy Statement, and adding or removing a Connection. Five wrong tries
        lock it for 15 minutes.
      </p>
      <form action={formAction} className="flex flex-col gap-4">
        <PinInput name="newPin" label="New PIN" isNew />
        <PinInput name="confirmPin" label="Confirm PIN" isNew />
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Saving…" : "Set PIN"}
        </button>
        <FormStatus state={state} />
      </form>
    </section>
  );
}
