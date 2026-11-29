import { changePin } from "@/app/pin/actions";
import { PinForm } from "@/components/pin/pin-form";
import { PinInput } from "@/components/pin/pin-input";

export default function SettingsPage() {
  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-3xl font-semibold">Settings</h1>
      <section className="flex max-w-md flex-col gap-4">
        <h2 className="text-xl font-semibold">Change PIN</h2>
        <PinForm action={changePin} submitLabel="Change PIN">
          <PinInput name="newPin" label="New PIN" isNew />
          <PinInput name="confirmPin" label="Confirm new PIN" isNew />
        </PinForm>
      </section>
    </div>
  );
}
