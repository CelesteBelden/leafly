/** One turn of the AI panel's conversation. */
export type ChatMessage = { role: "owner" | "assistant"; text: string };

const MAX_MESSAGES = 40;
const MAX_CHARS = 20_000;

/** Reads the panel's request body, untrusted: the last message must be the owner's. */
export function parseChat(body: unknown): ChatMessage[] | null {
  const list = (body as { messages?: unknown })?.messages;
  if (!Array.isArray(list) || list.length === 0) return null;
  const messages = list.slice(-MAX_MESSAGES).map((m) => ({
    role: m?.role === "assistant" ? ("assistant" as const) : ("owner" as const),
    text: typeof m?.text === "string" ? m.text.slice(0, MAX_CHARS) : "",
  }));
  const last = messages.at(-1)!;
  return last.role === "owner" && last.text.trim() ? messages : null;
}

/** What each page is, by its first path segment, so Claude knows what the owner is looking at. */
const PAGES: Record<string, string> = {
  "": "the Dashboard",
  transactions: "the Transactions page, where they re-categorise Transactions and accept or reject Suggested rules (suggest_rule)",
  spending: "the Spending page",
  recurring: "the Recurring charges page",
  goals: "the Goals page, where they track Goals and accept Suggested goals. If they want a new Goal, work it out with them as described under Goals and submit it with suggest_goal",
  investments: "the Investments tab, where they see their Asset allocation and Drift, confirm Funds' Look-through allocations and keep their IPS on the Policy page (draft_proposal, look_up_funds, draft_initial_ips, suggest_policy_revision)",
  proposals: "the Proposals page, where they review, approve or reject Proposals (draft_proposal)",
  learn: "the Learn page, where they read Lessons (write_lesson)",
  settings: "Settings, where they manage Connections (adding, removing and Re-authentication), change their PIN and set the Unusual charge threshold",
};

/**
 * The page the panel was opened on, from the request body (untrusted): only a known page
 * becomes a description, so nothing the browser sends reaches the prompt as is.
 */
export function pageContext(path: unknown): string | null {
  if (typeof path !== "string" || !path.startsWith("/")) return null;
  return PAGES[path.split(/[/?#]/)[1] ?? ""] ?? null;
}

/**
 * `claude -p` keeps no session, so each question carries the conversation so far, and the
 * page the owner has open.
 */
export function chatPrompt(messages: ChatMessage[], page: string | null = null): string {
  const where = page ? `The owner is on ${page}.\n\n` : "";
  const question = messages.at(-1)!.text;
  if (messages.length === 1) return `${where}${page ? "The owner's message:\n\n" : ""}${question}`;
  const earlier = messages
    .slice(0, -1)
    .map((m) => `${m.role === "owner" ? "Owner" : "You"}: ${m.text}`)
    .join("\n\n");
  return `${where}The conversation so far:\n\n${earlier}\n\nThe owner's new message:\n\n${question}`;
}
