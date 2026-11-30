import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { isRunAuthorized } from "@/server/ai-runner";
import { createToolServer } from "@/server/ai-runner/tools";
import { getDb } from "@/server/db";
import { plaidEnv } from "@/server/plaid/client";

/**
 * Leafly's tools over MCP, for the AI runner's `claude -p` (docs/adr/0009): read-only, except
 * suggest_goal, which writes only a Suggested goal (docs/adr/0011). Stateless
 * Streamable HTTP with JSON responses. src/proxy.ts already limits it to localhost; on top of
 * that it answers only a token issued for a run in progress.
 */
export async function POST(request: Request) {
  if (!isRunAuthorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  const server = createToolServer(await getDb(), plaidEnv());
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(request);
}
