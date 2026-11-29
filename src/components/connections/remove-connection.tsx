"use client";

import { removeConnectionAction } from "@/app/(app)/connections/actions";
import { PinForm } from "@/components/pin/pin-form";

/** PIN-guarded removal of one Connection, tucked behind a disclosure. */
export function RemoveConnection({ connectionId, institutionName }: { connectionId: string; institutionName: string }) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-red-700 hover:underline dark:text-red-400">Remove Connection</summary>
      <div className="mt-3 flex flex-col gap-3 rounded-md border border-red-200 p-4 dark:border-red-900">
        <p className="text-zinc-600 dark:text-zinc-400">
          Removing {institutionName} stops syncing it. Its history stays in Leafly. On Plaid&apos;s Trial plan,
          removing a Connection doesn&apos;t free up one of your 10.
        </p>
        <PinForm action={removeConnectionAction} submitLabel={`Remove ${institutionName}`}>
          <input type="hidden" name="connectionId" value={connectionId} />
        </PinForm>
      </div>
    </details>
  );
}
