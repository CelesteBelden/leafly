"use client";

import { useState, useTransition } from "react";
import { previewRevisionAction, saveRevisionAction, type PreviewState } from "@/app/(app)/investments/policy/actions";
import { PinForm } from "@/components/pin/pin-form";
import { ComparisonView } from "./comparison";


/** Edit the IPS, compare before and after, then save with the PIN. */
export function RevisionEditor({ draft }: { draft: string }) {
  const [text, setText] = useState(draft);
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<(PreviewState & { of: string }) | null>(null);
  const [pending, start] = useTransition();
  const current = preview?.of === text ? preview : null;
  return (
    <div className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm">
        Your IPS, in Markdown
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={24}
          spellCheck
          className="w-full max-w-3xl rounded-md border border-zinc-300 bg-transparent p-3 font-mono text-sm dark:border-zinc-700"
        />
      </label>
      <label className="flex max-w-3xl flex-col gap-1 text-sm">
        What changed, and why
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className="rounded-md border border-zinc-300 bg-transparent px-3 py-1.5 dark:border-zinc-700" />
      </label>
      <button
        type="button"
        disabled={pending}
        onClick={() => start(async () => setPreview({ ...(await previewRevisionAction(text)), of: text }))}
        className="self-start rounded-md border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
      >
        {pending ? "Comparing…" : "Compare with the current IPS"}
      </button>
      {preview && !current && <p className="text-sm text-zinc-500">You&apos;ve changed it since comparing: compare again before saving.</p>}
      {current && !current.ok && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {current.error} It can&apos;t be saved until that&apos;s fixed.
        </p>
      )}
      {current?.ok && (
        <section aria-label="Before and after" className="flex max-w-3xl flex-col gap-4">
          <h2 className="text-xl font-semibold">Before and after</h2>
          <ComparisonView comparison={current.comparison} />
          <div className="max-w-md">
            <PinForm action={saveRevisionAction} submitLabel="Save this Policy revision">
              <input type="hidden" name="text" value={text} />
              <input type="hidden" name="note" value={note} />
            </PinForm>
          </div>
        </section>
      )}
    </div>
  );
}
