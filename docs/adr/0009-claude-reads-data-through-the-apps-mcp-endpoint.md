# Claude reads the owner's data through the app's own MCP endpoint

PGlite allows one open handle per data folder, and the running Next.js server holds `data/db`, so a separate MCP server process can't read the database. The app therefore serves Leafly's tools itself, at `/api/mcp`, as a stateless Streamable HTTP MCP server with JSON responses. The AI runner starts `claude -p` pointed at that endpoint, with every built-in tool off (`--tools ""`), only Leafly's server loaded (`--strict-mcp-config`) and allowed (`--allowedTools "mcp__leafly__*"`), none of the owner's settings or CLAUDE.md files (`--setting-sources ""`, run from an empty folder), and Leafly's own system prompt in place of Claude Code's.

Each run gets a random token, sent as a `Bearer` header through the `--mcp-config` JSON. The endpoint answers only a token for a run in progress, on top of the localhost-only owner check, and the token is dropped when the run ends.

## Consequences

- Every tool only reads (ADR-0002) and reuses the server modules the pages use, scoped to the active `PLAID_ENV`. Tools return summaries; individual Transactions come from a separate paged tool.
- Masking (ADR-0005): tools never return account masks or official names. Runs of four or more digits in a Transaction's description are masked, since banks put account and reference numbers there. Amounts, merchant names and Account names are sent.
- The cloud swap replaces `claude -p` with the Claude Agent SDK, which can keep using the same MCP endpoint or the same tool definitions in process.
