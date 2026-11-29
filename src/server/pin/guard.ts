import type { Db } from "../db";
import { verifyPin, type PinCheck } from "./index";

/** What a PIN-guarded form shows after submitting. Serialisable, so a Server Action can return it. */
export type PinFormState =
  | { status: "idle" }
  | { status: "done"; message: string; data?: Record<string, string> }
  | { status: "error"; message: string; lockedUntil?: string };

/** What a guarded action returns: a success message, optionally with data for the client. */
export type PinActionResult = string | { message: string; data: Record<string, string> };

/**
 * Wraps an action so it runs only after the PIN in the form's `pin` field verifies.
 * Use it to build Server Actions for `<PinForm>`. The action returns a success message
 * (and optional data), or throws an error from `userFacingErrors` for a user-facing failure.
 */
export function pinGuarded(
  getDb: () => Promise<Db>,
  action: (formData: FormData, db: Db) => Promise<PinActionResult>,
  userFacingErrors: (new (...args: never[]) => Error)[] = [],
): (prev: PinFormState, formData: FormData) => Promise<PinFormState> {
  return async (_prev, formData) => {
    const db = await getDb();
    const check = await verifyPin(db, String(formData.get("pin") ?? ""));
    if (!check.ok) return toError(check);
    try {
      const result = await action(formData, db);
      return typeof result === "string" ? { status: "done", message: result } : { status: "done", ...result };
    } catch (e) {
      if (e instanceof PinActionError || userFacingErrors.some((E) => e instanceof E)) {
        return { status: "error", message: (e as Error).message };
      }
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
