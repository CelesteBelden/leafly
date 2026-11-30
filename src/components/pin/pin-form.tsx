"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
import type { PinFormState } from "@/server/pin/guard";
import { PinInput } from "./pin-input";
import { buttonClass, FormStatus } from "./form-status";

type Props = {
  /** A Server Action built with `pinGuarded`. */
  action: (prev: PinFormState, formData: FormData) => Promise<PinFormState>;
  submitLabel: string;
  /** Extra fields the action needs; the PIN field is added after them. */
  children?: ReactNode;
  /** Called once each time the action succeeds, with any data it returned. */
  onDone?: (data: Record<string, string> | undefined) => void;
  /** Hide the success message, for example when `onDone` shows its own. */
  quietOnDone?: boolean;
};

/**
 * The reusable PIN prompt. It wraps any action that needs the PIN: Approvals, Policy
 * revisions, and adding or removing a Connection.
 */
export function PinForm({ action, submitLabel, children, onDone, quietOnDone = false }: Props) {
  const [state, formAction, pending] = useActionState(action, { status: "idle" });
  const onDoneRef = useRef(onDone);
  // The result already handed to onDone. Next.js keeps visited pages alive and re-runs their
  // Effects when the owner comes back, so without this an old success (such as a used Link
  // token) would fire again.
  const handled = useRef<PinFormState | null>(null);
  useEffect(() => {
    onDoneRef.current = onDone;
  });
  useEffect(() => {
    if (state.status !== "done" || handled.current === state) return;
    handled.current = state;
    onDoneRef.current?.(state.data);
  }, [state]);
  const shown = quietOnDone && state.status === "done" ? { status: "idle" as const } : state;
  return (
    <form action={formAction} className="flex flex-col gap-4">
      {children}
      <PinInput name="pin" label="Your PIN" />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Checking…" : submitLabel}
      </button>
      <FormStatus state={shown} />
    </form>
  );
}
