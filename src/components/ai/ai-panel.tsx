"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { suggestionsSinceAction } from "@/app/(app)/goals/actions";
import { GoalSuggestion } from "@/components/goals/suggestion-card";
import type { AiEvent } from "@/server/ai-runner";
import { WRITE_TOOLS } from "@/server/ai-runner/write-tools";
import type { SuggestionCard } from "@/server/goals";
import { Reply } from "./reply";

type Turn = { role: "owner" | "assistant"; text: string; tools: string[]; error?: string; done: boolean; goals?: SuggestionCard[] };

/** What each Leafly tool (src/server/ai-runner/tools.ts) is called in the panel. */
const TOOL_LABELS: Record<string, string> = {
  get_balances: "Balances",
  get_net_worth_history: "Net worth history",
  get_spending: "Spending",
  get_recurring_charges: "Recurring charges",
  get_holdings: "Holdings",
  list_transactions: "Transactions",
  get_asset_allocation: "Asset allocation",
  get_costs_and_concentration: "Expense ratios and Concentration risk",
  get_goals: "Goals",
  get_categorization_rules: "Categorization rules",
  suggest_goal: "Suggested a Goal",
  suggest_rule: "Suggested a rule",
  draft_proposal: "Drafted a Proposal",
  look_up_funds: "Looked up Funds",
  write_lesson: "Wrote a Lesson",
  get_ips: "IPS",
  draft_initial_ips: "Drafted your first IPS",
  suggest_policy_revision: "Suggested a Policy revision",
};

const EXAMPLES = ["What's my Net worth?", "Where did my money go last month?", "Which Recurring charges cost me the most?"];
/** On the Goals page the panel is mostly for working out Goals. */
const GOAL_EXAMPLES = ["I want to make a new financial goal.", "Which Goal would help me most right now?", "How are my Goals going?"];
/** On the Policy page the panel is mostly for working out the IPS. */
const POLICY_EXAMPLES = ["Help me set up my IPS.", "What is a Target allocation?", "Should my IPS change?"];

/** The AI panel, on every page: ask Claude about the owner's data, with replies streamed in. */
export function AiPanel() {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const busy = turns.at(-1)?.done === false;
  // Sent with each question, so Claude knows which page the owner has open.
  const page = usePathname();
  const router = useRouter();
  const examples = page.startsWith("/goals") ? GOAL_EXAMPLES : page.startsWith("/investments/policy") ? POLICY_EXAMPLES : EXAMPLES;
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [turns]);

  const updateLast = (f: (t: Turn) => Turn) => setTurns((ts) => [...ts.slice(0, -1), f(ts.at(-1)!)]);

  async function ask(question: string) {
    question = question.trim();
    if (!question || busy) return;
    const history = [...turns.filter((t) => t.text), { role: "owner" as const, text: question }];
    setTurns([...turns, { role: "owner", text: question, tools: [], done: true }, { role: "assistant", text: "", tools: [], done: false }]);
    setDraft("");
    const startedAt = new Date().toISOString();
    let suggested = false;
    let wrote = false;
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history.map(({ role, text }) => ({ role, text })), page }),
      });
      if (!res.ok || !res.body) throw new Error(`The app couldn't start Claude (${res.status}).`);
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const lines = (buffer + value).split("\n");
        buffer = lines.pop()!;
        for (const line of lines.filter(Boolean)) {
          const e = JSON.parse(line) as AiEvent;
          if (e.type === "tool" && e.name === "suggest_goal") suggested = true;
          if (e.type === "tool" && (WRITE_TOOLS as readonly string[]).includes(e.name)) wrote = true;
          updateLast((t) =>
            e.type === "text" ? { ...t, text: t.text + e.text }
            : e.type === "tool" ? { ...t, tools: t.tools.includes(e.name) ? t.tools : [...t.tools, e.name] }
            : e.type === "error" ? { ...t, error: e.message }
            : t,
          );
        }
      }
      // Suggested goals Claude submitted in this reply, for the owner to accept or reject here.
      const goals = suggested ? await suggestionsSinceAction(startedAt) : [];
      updateLast((t) => ({ ...t, done: true, goals }));
    } catch (e) {
      updateLast((t) => ({ ...t, error: (e as Error).message, done: true }));
    } finally {
      // Claude saved something, such as Suggested rules or a Lesson: redraw the page behind the
      // panel so it shows up without the owner having to reload.
      if (wrote) router.refresh();
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    ask(draft);
  };
  const keys = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) submit(e);
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed right-4 bottom-4 z-40 rounded-full bg-emerald-700 px-4 py-2 text-sm font-medium text-white shadow-lg hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
      >
        Ask Claude
      </button>
    );
  }

  return (
    <aside
      aria-label="Ask Claude"
      onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
      className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-zinc-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-950"
    >
      <header className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
        <h2 className="font-semibold">Ask Claude</h2>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="rounded px-2 text-xl leading-none text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100">
          ×
        </button>
      </header>

      <div ref={log} className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-4 text-sm">
        {turns.length === 0 && (
          <div className="flex flex-col gap-2 text-zinc-600 dark:text-zinc-400">
            <p>
              Ask about your Accounts, spending, Recurring charges or Holdings. Claude can also draft a Proposal, look up your Funds, write a
              Lesson, and suggest Goals and Categorization rules. It can&apos;t change anything itself: each result waits for your decision.
            </p>
            {examples.map((q) => (
              <button key={q} type="button" onClick={() => ask(q)} className="self-start rounded-full border border-zinc-300 px-3 py-1 text-left hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900">
                {q}
              </button>
            ))}
          </div>
        )}
        {turns.map((t, i) =>
          t.role === "owner" ? (
            <p key={i} className="max-w-[85%] self-end rounded-lg bg-emerald-50 px-3 py-2 whitespace-pre-wrap dark:bg-emerald-950/50">
              {t.text}
            </p>
          ) : (
            <div key={i} className="flex flex-col gap-1">
              {t.tools.length > 0 && (
                <p className="text-xs text-zinc-500">Looked at: {t.tools.map((n) => TOOL_LABELS[n] ?? n).join(" · ")}</p>
              )}
              {t.text ? <Reply text={t.text} done={t.done} /> : !t.done && <p className="text-zinc-500">Thinking…</p>}
              {t.error && <p className="text-red-700 dark:text-red-400">{t.error}</p>}
              {t.goals?.map((g) => <GoalSuggestion key={g.id} card={g} inPanel />)}
              <p className="text-xs text-zinc-500">Not financial advice.</p>
            </div>
          ),
        )}
        <p className="sr-only" aria-live="polite">
          {busy ? "Claude is answering" : turns.length > 0 ? "Answer ready" : ""}
        </p>
      </div>

      <form onSubmit={submit} className="flex gap-2 border-t border-zinc-200 p-3 dark:border-zinc-800">
        <label htmlFor="ai-question" className="sr-only">
          Your question
        </label>
        <textarea
          id="ai-question"
          ref={input}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={keys}
          rows={2}
          placeholder="Ask about your money…"
          className="flex-1 resize-none rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
        />
        <button
          type="submit"
          disabled={busy || !draft.trim()}
          className="self-end rounded-md bg-emerald-700 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
        >
          Send
        </button>
      </form>
    </aside>
  );
}
