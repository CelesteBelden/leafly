import { connection } from "next/server";
import { Suspense } from "react";
import { Term } from "@/components/glossary/term";
import { ThresholdForm } from "@/components/settings/threshold-form";
import { getDb } from "@/server/db";
import { getThreshold } from "@/server/unusual";

export default function UnusualChargeSettingsPage() {
  return (
    <section className="flex max-w-md flex-col gap-4">
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        A new charge from a merchant you&apos;ve never paid is always flagged as an <Term name="Unusual charge" />. Set an
        amount to also flag any charge above it. Each flagged charge sends a Windows notification.
      </p>
      <Suspense fallback={null}>
        <Threshold />
      </Suspense>
    </section>
  );
}

async function Threshold() {
  await connection();
  return <ThresholdForm current={await getThreshold(await getDb())} />;
}
