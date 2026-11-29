# The Claude Code CLI runs the AI locally

A third-party app can't sign in with a Claude.ai subscription, but the owner's own app can start the Claude Code CLI (`claude -p`), which already uses the owner's subscription login. All AI calls go through one AI runner module. Locally it starts the CLI with Leafly's tools. A cloud deployment would swap in the Claude Agent SDK with an Anthropic API key, which is billed separately.

## Consequences

- This works only because one person uses the app on their own machine. Distributing the app would require API-key billing.
- What the tools return is sent to Anthropic. Tools mask account numbers and personal identity data and return summaries by default. Raw financial figures are allowed.
