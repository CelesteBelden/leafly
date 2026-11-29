"use client";

import { useActionState, type ReactNode } from "react";
import type { PinFormState } from "@/server/pin/guard";
import { PinInput } from "./pin-input";
import { buttonClass, FormStatus } from "./form-status";

type Props = {
  /** A Server Action built with `pinGuarded`. */
  action: (prev: PinFormState, formData: FormData) => Promise<PinFormState>;
  submitLabel: string;
  /** Extra fields the action needs; the PIN field is added after them. */
  children?: ReactNode;
};

/**
 * The reusable PIN prompt. It wraps any action that needs the PIN: Approvals, Policy
 * revisions, and adding or removing a Connection.
 */
export function PinForm({ action, submitLabel, children }: Props) {
  const [state, formAction, pending] = useActionState(action, { status: "idle" });
  return (
    <form action={formAction} className="flex flex-col gap-4">
      {children}
      <PinInput name="pin" label="Your PIN" />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Checking…" : submitLabel}
      </button>
      <FormStatus state={state} />
    </form>
  );
}
