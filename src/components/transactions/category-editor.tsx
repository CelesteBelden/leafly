"use client";

import { useActionState, type ReactNode } from "react";
import { changeCategoryAction, type CategoryFormState } from "@/app/(app)/transactions/actions";

const field = "rounded border border-zinc-300 bg-transparent px-2 py-1 dark:border-zinc-700";

/**
 * A Transaction's Category, which opens a form to change it. Saving a Categorization rule is
 * offered (ticked by default) with the merchant name pre-filled, so it can be shortened.
 * `ruleTerm` is the server-rendered glossary term, since Term reads GLOSSARY.md on the server.
 */
export function CategoryEditor(props: {
  id: string;
  category: string | null;
  suggestion: string;
  listId: string;
  ruleTerm: ReactNode;
}) {
  const [state, action, pending] = useActionState<CategoryFormState, FormData>(changeCategoryAction, { status: "idle" });
  return (
    <details>
      <summary className="cursor-pointer list-none underline decoration-dotted underline-offset-4">
        {props.category ?? "Uncategorized"}
      </summary>
      <form action={action} className="mt-2 flex w-64 flex-col gap-2 text-xs no-underline">
        <input type="hidden" name="id" value={props.id} />
        <label className="flex flex-col gap-1">
          New Category
          <input name="category" list={props.listId} required maxLength={60} defaultValue={props.category ?? ""} className={field} />
        </label>
        <label className="flex items-start gap-2">
          <input type="checkbox" name="rule" value="1" defaultChecked className="mt-0.5" />
          <span>Save as a {props.ruleTerm} for every Transaction containing:</span>
        </label>
        <input name="contains" aria-label="Text the rule matches" defaultValue={props.suggestion} className={field} />
        <button
          type="submit"
          disabled={pending}
          className="w-fit rounded bg-emerald-700 px-3 py-1 text-white hover:bg-emerald-800 disabled:opacity-60"
        >
          {pending ? "Saving…" : "Save"}
        </button>
        <p role={state.status === "error" ? "alert" : "status"} className={state.status === "error" ? "text-red-700 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}>
          {state.message}
        </p>
      </form>
    </details>
  );
}
