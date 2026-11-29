type Props = { name: string; label: string; isNew?: boolean };

/** A masked six-digit PIN field. */
export function PinInput({ name, label, isNew = false }: Props) {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {label}
      <input
        name={name}
        type="password"
        inputMode="numeric"
        pattern="[0-9]{6}"
        minLength={6}
        maxLength={6}
        required
        autoComplete={isNew ? "new-password" : "current-password"}
        className="w-40 rounded-md border border-zinc-300 bg-white px-3 py-2 font-mono text-lg tracking-[0.4em] text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
      />
    </label>
  );
}
