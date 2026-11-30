import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { getAiRunner, runKind } from "@/server/ai-runner";
import { createToolServer } from "@/server/ai-runner/tools";
import { getDb } from "@/server/db";
import { getNotifier } from "@/server/notifier";
import { plaidEnv } from "@/server/plaid/client";
import { getQuoteProvider } from "@/server/quotes";

/**
 * Leafly's tools over MCP, for the AI runner's `claude -p` (docs/adr/0009): read-only, except
 * for the AI panel's chat, which also gets the writing tools (docs/adr/0011, docs/adr/0012).
 * Stateless Streamable HTTP with JSON responses. src/proxy.ts already limits it to localhost;
 * on top of that it answers only a token issued for a run in progress.
 */
export async function POST(request: Request) {
  const kind = runKind(request.headers.get("authorization"));
  if (!kind) return new Response("Unauthorized", { status: 401 });
  const chat = kind === "chat" ? { runner: getAiRunner(), quotes: getQuoteProvider(), notifier: getNotifier() } : undefined;
  const server = createToolServer(await getDb(), plaidEnv(), undefined, undefined, chat);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(request);
}
