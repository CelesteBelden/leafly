import { getAiRunner } from "@/server/ai-runner";
import { chatPrompt, pageContext, parseChat } from "@/server/ai-runner/chat";

/**
 * The AI panel's question, answered as newline-delimited JSON AiEvents while Claude writes.
 * src/proxy.ts limits it to localhost; the Origin check stops other websites from starting a
 * run through the owner's browser.
 */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || URL.parse(origin)?.host !== request.headers.get("host")) return new Response("Forbidden", { status: 403 });
  const input = await request.json().catch(() => null);
  const messages = parseChat(input);
  if (!messages) return new Response("Bad request", { status: 400 });

  const prompt = chatPrompt(messages, pageContext((input as { page?: unknown }).page));
  const events = getAiRunner().stream({ prompt, goals: true })[Symbol.asyncIterator]();
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await events.next();
      if (done) controller.close();
      else controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`));
    },
    // The owner left or the request was aborted: stop the run.
    async cancel() {
      await events.return?.();
    },
  });
  return new Response(body, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}
