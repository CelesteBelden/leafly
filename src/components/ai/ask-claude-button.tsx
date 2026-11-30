"use client";

import type { ReactNode } from "react";

/** The event the AI panel listens for: it opens and asks `detail` as the owner's message. */
export const ASK_EVENT = "leafly:ask";

/** Opens the AI panel with a question already asked. */
export function AskClaudeButton({ question, children }: { question: string; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new CustomEvent(ASK_EVENT, { detail: question }))}
      className="rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-800"
    >
      {children}
    </button>
  );
}
