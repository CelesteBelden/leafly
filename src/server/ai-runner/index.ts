import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * The single entry point for all AI calls (docs/adr/0005, docs/adr/0009). Locally it starts
 * `claude -p` with every built-in tool off and only Leafly's read-only tools, served by the
 * app at /api/mcp behind a token issued for that one run. In the cloud the Claude Agent SDK
 * takes its place.
 */
export interface AiRunner {
  run(request: AiRequest): Promise<AiResult>;
}

export interface AiRequest {
  prompt: string;
}

export interface AiResult {
  text: string;
}

export const SYSTEM_PROMPT = `You are the assistant inside Leafly, a personal-finance app with one owner, who is learning finance through it.
Answer from the owner's own data, using the leafly tools; never guess a figure. Start with the summary tools and list individual Transactions only when needed.
Use official finance terms (such as Net worth, Cash flow, Holding, Recurring charge, Cost basis) and explain them briefly when they come up.
Leafly is a learning and analysis tool, not financial advice: say so when you discuss what the owner could do.`;

const RUN_TIMEOUT_MS = 5 * 60_000;

// Tokens for runs in progress. On globalThis so the route handler sees the same set across
// Next.js module instances and hot reloads.
const g = globalThis as typeof globalThis & { __leaflyRunTokens?: Set<string> };
const runTokens = (g.__leaflyRunTokens ??= new Set());

/** Whether an Authorization header carries the token of a run in progress. */
export function isRunAuthorized(authorization: string | null): boolean {
  const token = authorization?.match(/^Bearer (\S+)$/)?.[1];
  return token !== undefined && runTokens.has(token);
}

/** The `claude -p` arguments for one run. The prompt goes in on stdin. */
export function claudeArgs(mcpUrl: string, token: string): string[] {
  const mcpConfig = { mcpServers: { leafly: { type: "http", url: mcpUrl, headers: { Authorization: `Bearer ${token}` } } } };
  return [
    "-p",
    "--output-format", "json",
    "--tools", "", // no built-in tools: no Bash, files or web
    "--strict-mcp-config", "--mcp-config", JSON.stringify(mcpConfig), // only Leafly's server
    "--allowedTools", "mcp__leafly__*",
    "--setting-sources", "", // none of the owner's settings, hooks or CLAUDE.md files
    "--no-session-persistence",
    "--disable-slash-commands",
    "--system-prompt", SYSTEM_PROMPT,
  ];
}

function runClaude(prompt: string): Promise<AiResult> {
  const token = randomBytes(32).toString("base64url");
  const mcpUrl = `http://127.0.0.1:${process.env.PORT ?? 3000}/api/mcp`;
  // An empty folder, so no project files or CLAUDE.md are picked up.
  const cwd = path.join(os.tmpdir(), "leafly-ai");
  mkdirSync(cwd, { recursive: true });
  // Claude has no tool that could read them, but Plaid's secrets have no reason to be there.
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith("PLAID_")) delete env[k];

  runTokens.add(token);
  return new Promise<AiResult>((resolve, reject) => {
    const child = spawn("claude", claudeArgs(mcpUrl, token), { cwd, env, stdio: "pipe", windowsHide: true });
    const timer = setTimeout(() => child.kill(), RUN_TIMEOUT_MS);
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        const r = JSON.parse(out) as { is_error?: boolean; result?: string };
        if (r.is_error || typeof r.result !== "string") throw new Error(r.result || "no result");
        resolve({ text: r.result });
      } catch (e) {
        reject(new Error(`claude -p failed (exit ${code}): ${err.trim() || (e as Error).message}`));
      }
    });
    child.stdin.end(prompt);
  }).finally(() => runTokens.delete(token));
}

export function getAiRunner(): AiRunner {
  return { run: ({ prompt }) => runClaude(prompt) };
}
