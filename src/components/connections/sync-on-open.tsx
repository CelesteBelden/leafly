"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { syncOnOpenAction } from "@/app/(app)/connections/actions";

/**
 * Syncs once when the app is opened (a full page load), unless a Sync ran in the last
 * 5 minutes. Client-side navigation keeps this mounted, so moving between pages doesn't repeat it.
 */
export function SyncOnOpen() {
  const router = useRouter();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    syncOnOpenAction()
      .then((ran) => {
        if (ran) router.refresh();
      })
      .catch(() => undefined);
  }, [router]);
  return null;
}
