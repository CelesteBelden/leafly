import type { Db } from "../db";
import { verifyPin, type PinCheck } from "./index";

/** What a PIN-guarded form shows after submitting. Serialisable, so a Server Action can return it. */
export type PinFormState =
  | { status: "idle" }
  | { status: "done"; message: string }
  | { status: "error"; message: string; lockedUntil?: string };

/**
 * Wraps an action so it runs only after the PIN in the form's `pin` field verifies.
 * Use it to build Server Actions for `<PinForm>`. The action returns a success message,
 * or throws `PinActionError` for a user-facing failure.
 */
export function pinGuarded(
  getDb: () => Promise<Db>,
  action: (formData: FormData, db: Db) => Promise<string>,
): (prev: PinFormState, formData: FormData) => Promise<PinFormState> {
  return async (_prev, formData) => {
    const db = await getDb();
    const check = await verifyPin(db, String(formData.get("pin") ?? ""));
    if (!check.ok) return toError(check);
    try {
      return { status: "done", message: await action(formData, db) };
    } catch (e) {
      if (e instanceof PinActionError) return { status: "error", message: e.message };
      throw e;
    }
  };
}

export class PinActionError extends Error {}

function toError(check: Exclude<PinCheck, { ok: true }>): PinFormState {
  switch (check.reason) {
    case "not-set":
      return { status: "error", message: "Set up your PIN first." };
    case "invalid":
      return { status: "error", message: "Your PIN is 6 digits." };
    case "wrong":
      return {
        status: "error",
        message: `Wrong PIN. ${check.attemptsLeft} ${check.attemptsLeft === 1 ? "try" : "tries"} left before a 15-minute lock.`,
      };
    case "locked":
      return {
        status: "error",
        message: "Too many wrong tries. PIN is locked",
        lockedUntil: check.lockedUntil.toISOString(),
      };
  }
}
