import { changePin } from "@/app/pin/actions";
import { Term } from "@/components/glossary/term";
import { PinForm } from "@/components/pin/pin-form";
import { PinInput } from "@/components/pin/pin-input";

export default function PinSettingsPage() {
  return (
    <section className="flex max-w-md flex-col gap-4">
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Your <Term name="PIN" /> guards an Approval, a Policy revision, and adding or removing a Connection.
      </p>
      <PinForm action={changePin} submitLabel="Change PIN">
        <PinInput name="newPin" label="New PIN" isNew />
        <PinInput name="confirmPin" label="Confirm new PIN" isNew />
      </PinForm>
    </section>
  );
}
