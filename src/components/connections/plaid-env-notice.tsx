import { connection } from "next/server";
import { plaidEnv, PlaidConfigError, type PlaidEnvName } from "@/server/plaid/client";

/**
 * Which Plaid environment is active, or why none is. Never ambiguous. Read per request (not
 * baked into the static shell), so editing .env.local can't leave a stale notice.
 */
export async function PlaidEnvNotice() {
  await connection();
  let env: PlaidEnvName;
  try {
    env = plaidEnv();
  } catch (e) {
    if (!(e instanceof PlaidConfigError)) throw e;
    return (
      <p role="alert" className="w-fit rounded-md bg-red-50 px-3 py-2 text-sm text-red-900 dark:bg-red-950 dark:text-red-200">
        {e.message}
      </p>
    );
  }
  return env === "production" ? (
    <p className="w-fit rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
      <strong>Plaid Production: real accounts.</strong> Each new Connection permanently uses one of the Trial
      plan&apos;s 10, even if you remove it later.
    </p>
  ) : (
    <p className="w-fit rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
      <strong>Plaid Sandbox: test data only.</strong> Whichever Institution you pick, Plaid returns fake Accounts.
      Log in with <code>user_good</code> / <code>pass_good</code>. To link real accounts, set{" "}
      <code>PLAID_ENV=production</code> and use your Production secret.
    </p>
  );
}

/** A small badge for the active environment, for the navigation bar. Read per request. */
export async function PlaidEnvBadge() {
  await connection();
  let env: PlaidEnvName | "misconfigured";
  try {
    env = plaidEnv();
  } catch {
    env = "misconfigured";
  }
  const style =
    env === "production"
      ? "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200"
      : env === "sandbox"
        ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200"
        : "bg-red-600 text-white";
  return (
    <span className={`rounded px-2 py-0.5 text-xs font-medium ${style}`} title="Plaid environment (PLAID_ENV)">
      {env === "production" ? "Production" : env === "sandbox" ? "Sandbox" : "PLAID_ENV invalid"}
    </span>
  );
}
