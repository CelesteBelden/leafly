# Leafly plan

Agreed 2026-11-28 in a planning grilling session. Terms are defined in [GLOSSARY.md](../GLOSSARY.md); hard-to-reverse decisions are in [docs/adr/](adr/). Work is tracked as GitHub issues labelled `task` or `bug`, and each issue's first line names its roadmap step.

## Product

- **One owner, forever.** There are no user accounts. Locally the app is reachable only from the owner's PC, and the PIN guards sensitive actions.
- **Runs locally on Windows**, built so it can move to Vercel and Neon later without a rewrite ([ADR-0004](adr/0004-postgres-via-pglite-locally-neon-later.md), [ADR-0005](adr/0005-claude-code-cli-as-local-ai-runtime.md)).
- **Uses official terms everywhere**, from the glossary. Every glossary term shown in the UI has a hover explanation that links to its Lesson.
- **Not financial advice.** Leafly is a personal learning and analysis tool.

## Stack

TypeScript, Next.js (bound to localhost only), Postgres through PGlite and Drizzle, Plaid's Node client, and the Claude Code CLI started from the app.

## Swappable modules

Each of these sits behind one interface so the cloud version is a swap, not a rewrite:

| Module | Local | Cloud (later) |
|---|---|---|
| Database | PGlite | Neon |
| AI runner | `claude -p` with Leafly's tools | Claude Agent SDK and an API key |
| Secret store | Windows DPAPI | Encrypted environment variables |
| Scheduler | Hourly while the PC is awake | Vercel Cron and Plaid webhooks |
| Owner check | Localhost only | Real login for the single owner |
| Notifier | Windows toasts (PowerShell WinRT) | Web push or email |

## Behaviour agreed so far

**Sync**
- Runs hourly while the PC is awake, whenever the app is opened, and from a Sync button.
- Every Connection requests 24 months of history.
- History is append-only ([ADR-0006](adr/0006-financial-history-is-append-only.md)).

**Categories**
- Plaid's categories are the starting point.
- The owner can re-categorise any Transaction, and each correction becomes a Categorization rule.
- In the AI panel Claude suggests new rules as Suggested rules, and the owner accepts or rejects each one on the Transactions page.

**Working with Claude**
- Every Claude run starts from a conversation in the AI panel. Pages have no buttons that start Claude; they show what Claude produced and the owner's decisions ([ADR-0012](adr/0012-claude-starts-only-from-the-ai-panel.md)).
- The chat's tools read the owner's data, or write a Suggested goal, a Suggested rule, a Proposal, a Fund's unconfirmed figures, or a Lesson. None of them moves money, changes the IPS or touches a Connection.

**Notifications** (Windows) are sent only for:
- a Connection that needs Re-authentication
- a Sync that fails repeatedly
- an Unusual charge
- a new Proposal ready to review

**PIN**
- Six digits, set on first run, stored only as a hash.
- Five wrong attempts lock it for 15 minutes.
- Required for an Approval, a Policy revision, and adding or removing a Connection.

**Data sent to Claude**
- Account numbers and personal identity data are masked.
- Tools return summaries by default, and individual Transactions only when Claude asks for them.

**Investments page**
- The navigation bar along the top has an Investments tab, broken down by Asset class: stocks, bonds, cash, real estate, crypto, and other. Inside it, tabs lead to Overview, Funds, Strategies and the IPS.
- Each Fund counts by its Look-through allocation ([ADR-0008](adr/0008-funds-counted-by-look-through-allocation.md)).
- In the AI panel the owner asks Claude for a Proposal for one Asset class or a rebalance of the whole Portfolio, and for Claude to look up Funds' Look-through allocations, which the owner then confirms on the Funds page.
- Every Proposal is checked against the whole Portfolio's Target allocation and the cash actually available before it's shown.

**IPS and Strategies**
- The IPS (`data/investment-policy.md`) drives Actionable proposals.
- The Strategy explorer shows what each well-known Strategy would do with the real Portfolio.
- The owner can adopt any Strategy through a Policy revision. Each revision shows a before-and-after comparison, needs the PIN, and is kept in version history.
- In the AI panel, IPS onboarding walks the owner through each part of a first IPS with their own figures, and later Claude suggests Policy revisions. Each becomes a Suggested Policy revision the owner saves with the PIN or rejects ([ADR-0013](adr/0013-claude-suggests-policy-revisions.md)).

**Proposals**
- Claude only drafts Proposals ([ADR-0002](adr/0002-claude-proposes-the-owner-decides.md)).
- An Approval produces an Order ticket, which the owner places at Fidelity ([ADR-0003](adr/0003-owner-places-fidelity-orders.md)).
- Valuations use Plaid's closing prices. Proposals fetch a fresh quote and record it, along with when it was taken.
- A Proposal expires at the end of the next trading day.
- An Approval with no Fill found within 3 trading days is flagged as an Unmatched approval.

**Goals**
- A Goal measures one thing Leafly computes from synced data: the balance of chosen Accounts, an amount owed, Net worth, Portfolio value, Emergency fund months, Cash flow, Savings rate, or spending in a Category. Its target and Target date are free.
- Progress runs from the value when the Goal started. With a Target date, the Goals page says whether it's on track and how much a month is still needed.
- After each Sync, each active Goal's value is recorded and reached Goals are marked.
- In the AI panel Claude works Goals out from the owner's own numbers, not industry rules of thumb, and submits each agreed one as a Suggested goal. The owner accepts or rejects it; no PIN is needed, because a Goal never moves money ([ADR-0011](adr/0011-claude-suggests-goals-the-owner-accepts-them.md)).

**Learning**
- Concept cards appear the first time a term is met.
- Claude writes a Lesson, or writes it again with the latest numbers, when the owner asks in the AI panel.
- Every Lesson follows the same layout: TL;DR, an explain-like-I'm-5 analogy, a diagram, the owner's own numbers, and a three-question Knowledge check generated from real data.
- The Learn page tracks Levels by topic. No feature is locked behind a quiz.
- Claude writes diagrams as Mermaid and charts as structured data, and the app draws both; Claude never returns raw HTML.
- The teaching style lives in a Leafly skill inside the repo, which the AI runner loads.

## Roadmap

1. **Plaid connection test.** Scaffold the app, link a sandbox Connection, sync Transactions and Holdings into the database, add the PIN, set up scheduled Sync, then link Columbia Bank and Fidelity for real. If live data can't be made to work, nothing else matters.
2. **Dashboard.** Accounts and Balances, Transactions, Categories, spending, Net worth, Recurring charges, Unusual charges, and glossary hover explanations.
3. **AI panel and learning.** The AI runner with read-only tools, the teaching skill, Concept cards, Lessons, Knowledge checks, and the Learn page.
4. **Investments tab.** Asset class views, Look-through allocations, Drift, Expense ratios, Concentration risk, the IPS, and the Strategy explorer.
5. **Proposals and Approval.** Proposals for one Asset class or the whole Portfolio, PIN Approval, Order tickets, Reconciliation, expiry, and Policy revisions.
6. **Budgets and tax ideas.** Budgets per Category, and tax-aware ideas such as harvesting losses to offset gains.
7. **Goals.** A Goals page tracking each Goal from synced data, and Suggested goals from the AI panel.
8. **Later.** Deployment to Vercel and Neon. One-tap Approval if a personal brokerage account is opened at a broker with a trading API.

## Research findings

Answered in [docs/research/plaid-fidelity-and-quotes.md](research/plaid-fidelity-and-quotes.md), which also lists what's still unconfirmed:

- **Fidelity** is one OAuth Institution in Plaid (`ins_12`), with Investments, Transactions and Balance. Linking it in Production (2026-11-29) confirmed its consent covers the NetBenefits 401(k) and HSA. Their Holdings came back empty until Leafly called `/investments/refresh`, which is why Sync now calls it. Workplace-plan Funds may have no Ticker symbol.
- **Columbia Bank** is supported (there's no "Umpqua" record any more), but which of its six records is the Pacific Northwest bank, and whether it uses OAuth, must be checked with `/institutions/search` before linking.
- **Trial plan** includes Investments, Transactions and both refresh endpoints. The only limit is 10 Production Connections, and removing one doesn't free a slot.
- **No `redirect_uri`:** Link's popup handles OAuth on desktop web. Production would require HTTPS redirects, so Leafly sends none.
- **Quotes** come from Finnhub's free plan: personal use, 60 calls per minute, real-time US stocks. ETF coverage is still to be tested; Tiingo is the fallback.
- **Sync limits:** `/investments/refresh` is capped at 20 per day per Connection, so it runs on the Sync button and Generate proposal, not hourly. A new team's investment data always arrives asynchronously, so the first Sync must poll.
