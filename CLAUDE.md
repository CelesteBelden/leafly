# Leafly

A local personal-finance app for one owner. It syncs bank and investment data through Plaid, teaches financial concepts, and uses Claude to draft investment Proposals. Not financial advice.

- **Scope and roadmap:** read [docs/plan.md](docs/plan.md) before starting any task. GitHub issues name their roadmap step on the first line.
- **Terms:** use the exact terms in [GLOSSARY.md](GLOSSARY.md) in code, UI copy, prompts and issues. The owner is learning finance through this app, so the official term is always the right one. When a new domain term comes up, add it to the glossary first.
- **Decisions:** read [docs/adr/](docs/adr/) before changing how data is synced, stored, shown to Claude, or acted on. Record a new decision as the next numbered ADR.

@AGENTS.md

## Guardrails

- **Claude proposes, the owner decides** ([ADR-0002](docs/adr/0002-claude-proposes-the-owner-decides.md)). Every tool exposed to the in-app AI either reads data or writes one of: a Proposal, a Suggested Policy revision, a Suggested goal, a Suggested rule, a Fund's unconfirmed figures, or a Lesson ([ADR-0011](docs/adr/0011-claude-suggests-goals-the-owner-accepts-them.md), [ADR-0012](docs/adr/0012-claude-starts-only-from-the-ai-panel.md), [ADR-0013](docs/adr/0013-claude-suggests-policy-revisions.md)). Placing Orders, changing the IPS, and adding or removing Connections run only in app code, behind the PIN.
- **Claude starts only from the AI panel** ([ADR-0012](docs/adr/0012-claude-starts-only-from-the-ai-panel.md)). Never add a page button that starts a Claude run; add a chat tool instead.
- **The repo is public; personal data stays in `data/`** ([ADR-0007](docs/adr/0007-personal-data-lives-outside-the-repo.md)). Commit only Plaid sandbox data and `*.example` files. If gitleaks blocks a commit, remove the secret; leave the hook in place.
- **History is append-only** ([ADR-0006](docs/adr/0006-financial-history-is-append-only.md)). Mark financial records as removed and keep the raw Plaid payloads.
- **Swappable modules:** reach the database, AI runner, secret store and scheduler only through their interfaces, so a cloud deployment stays a swap (see "Swappable modules" in the plan).
- **Plaid production has 10 Connections in total.** Develop against the sandbox. Re-linking in production uses up a Connection.

## Issues

Track work as GitHub issues with the `task` or `bug` label only. There are no milestones and no GitHub Actions workflows.
