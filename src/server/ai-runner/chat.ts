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

/**
 * `claude -p` keeps no session, so each question carries the conversation so far.
 */
export function chatPrompt(messages: ChatMessage[]): string {
  const question = messages.at(-1)!.text;
  if (messages.length === 1) return question;
  const earlier = messages
    .slice(0, -1)
    .map((m) => `${m.role === "owner" ? "Owner" : "You"}: ${m.text}`)
    .join("\n\n");
  return `The conversation so far:\n\n${earlier}\n\nThe owner's new message:\n\n${question}`;
}
