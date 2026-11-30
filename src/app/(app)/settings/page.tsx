import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { changePin } from "@/app/pin/actions";
import { Term } from "@/components/glossary/term";
import { PinForm } from "@/components/pin/pin-form";
import { PinInput } from "@/components/pin/pin-input";
import { ThresholdForm } from "@/components/settings/threshold-form";
import { getDb } from "@/server/db";
import { getThreshold } from "@/server/unusual";

export default function SettingsPage() {
  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-3xl font-semibold">Settings</h1>
      <section className="flex max-w-md flex-col gap-2">
        <h2 className="text-xl font-semibold">
          <Term name="Connection">Connections</Term>
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Add or remove a bank or brokerage, re-authenticate one that stopped syncing, or Sync now.
        </p>
        <Link href="/connections" className="self-start text-sm text-emerald-700 underline dark:text-emerald-400">
          Manage Connections
        </Link>
      </section>
      <section className="flex max-w-md flex-col gap-4">
        <h2 className="text-xl font-semibold">Change PIN</h2>
        <PinForm action={changePin} submitLabel="Change PIN">
          <PinInput name="newPin" label="New PIN" isNew />
          <PinInput name="confirmPin" label="Confirm new PIN" isNew />
        </PinForm>
      </section>
      <section className="flex max-w-md flex-col gap-4">
        <h2 className="text-xl font-semibold">
          <Term name="Unusual charge">Unusual charges</Term>
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          A new charge from a merchant you&apos;ve never paid is always flagged. Set an amount to also flag any charge
          above it. Each flagged charge sends a Windows notification.
        </p>
        <Suspense fallback={null}>
          <Threshold />
        </Suspense>
      </section>
    </div>
  );
}

async function Threshold() {
  await connection();
  return <ThresholdForm current={await getThreshold(await getDb())} />;
}
