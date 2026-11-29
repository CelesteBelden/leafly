"use client";

import { useState, useTransition } from "react";
import { previewRevisionAction, saveRevisionAction, type PreviewState } from "@/app/(app)/investments/policy/actions";
import { PinForm } from "@/components/pin/pin-form";

const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n * 10000) / 100}%`);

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
          <div className="grid gap-6 sm:grid-cols-2">
            <table className="text-left text-sm">
              <caption className="pb-1 text-left font-medium">Target allocation</caption>
              <thead className="text-zinc-500">
                <tr>
                  <th className="py-1 pr-3 font-medium">Asset class</th>
                  <th className="py-1 pr-3 text-right font-medium">Before</th>
                  <th className="py-1 text-right font-medium">After</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {current.comparison.targets.map((r) => (
                  <tr key={r.assetClass} className={`border-t border-zinc-100 dark:border-zinc-800 ${r.before !== r.after || r.driftBefore !== r.driftAfter ? "font-semibold" : ""}`}>
                    <td className="py-1 pr-3">{r.assetClass}</td>
                    <td className="py-1 pr-3 text-right">
                      {pct(r.before)} {r.driftBefore !== null && <span className="text-xs font-normal text-zinc-500">±{pct(r.driftBefore)}</span>}
                    </td>
                    <td className="py-1 text-right">
                      {pct(r.after)} {r.driftAfter !== null && <span className="text-xs font-normal text-zinc-500">±{pct(r.driftAfter)}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {current.comparison.limits.length > 0 && (
              <table className="self-start text-left text-sm">
                <caption className="pb-1 text-left font-medium">Limits</caption>
                <tbody className="tabular-nums">
                  {current.comparison.limits.map((r) => (
                    <tr key={r.name} className={`border-t border-zinc-100 dark:border-zinc-800 ${r.before !== r.after ? "font-semibold" : ""}`}>
                      <td className="py-1 pr-3">{r.name}</td>
                      <td className="py-1 pr-3 text-right">{pct(r.before)}</td>
                      <td className="py-1 text-right">{pct(r.after)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div>
            <p className="pb-1 text-sm font-medium">Every changed line</p>
            <pre className="overflow-x-auto rounded-md border border-zinc-200 p-3 text-xs dark:border-zinc-800">
              {current.comparison.lines
                .filter((l) => l.kind !== "same")
                .map((l, i) => (
                  <div key={i} className={l.kind === "added" ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 line-through dark:text-red-400"}>
                    <span className="sr-only">{l.kind === "added" ? "Added: " : "Removed: "}</span>
                    {l.kind === "added" ? "+ " : "− "}
                    {l.text || " "}
                  </div>
                ))}
            </pre>
          </div>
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
