import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { AiPanel } from "@/components/ai/ai-panel";
import { ConceptCard } from "@/components/glossary/concept-card";
import { SyncOnOpen } from "@/components/connections/sync-on-open";
import { seenConceptCards } from "@/server/concept-cards";
import { getDb } from "@/server/db";
import { isPinSet } from "@/server/pin";

/**
 * Every page in this group needs a PIN to exist first; until then, send the owner to /setup.
 *
 * On first run only, `next dev` logs "Could not validate `instant`... NEXT_REDIRECT" for this
 * redirect. It stops once the PIN is set. Opting out with `instant = false` would hide the
 * check for every page in the group, so it stays on.
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <SyncOnOpen />
      <Suspense fallback={null}>
        <RequirePin>{children}</RequirePin>
      </Suspense>
    </>
  );
}

async function RequirePin({ children }: { children: ReactNode }) {
  await connection();
  const db = await getDb();
  if (!(await isPinSet(db))) redirect("/setup");
  return (
    <>
      {children}
      <AiPanel />
      <ConceptCard seen={await seenConceptCards(db)} />
    </>
  );
}
