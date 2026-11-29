# Leafly

A personal finance app that runs locally. It links bank and investment accounts through [Plaid](https://plaid.com), shows live transactions, spending and net worth, teaches the financial concepts behind them, and uses Claude (through the Claude Code CLI) to analyse a portfolio and draft investment proposals for the owner to approve.

> **Not financial advice.** Leafly is a personal learning and analysis tool built for one person. Proposals are suggestions only. Leafly never places trades on its own, and nothing it shows is a recommendation to buy or sell any security.

## Status

Planning. See [docs/plan.md](docs/plan.md) for the roadmap, [GLOSSARY.md](GLOSSARY.md) for the terms used throughout, and [docs/adr/](docs/adr/) for key decisions.

## Running it

Leafly runs on Windows. It uses Windows' built-in encryption (DPAPI) to protect access tokens.

1. Install Node 22+, pnpm, and [gitleaks](https://github.com/gitleaks/gitleaks) (`winget install Gitleaks.Gitleaks`).
2. Run `pnpm install`. This also turns on the pre-commit secret scan.
3. Copy `.env.example` to `.env.local` and add your [Plaid keys](https://dashboard.plaid.com/developers/keys). Keep `PLAID_ENV=sandbox` until you're ready for real accounts.
4. Run `pnpm dev`, open http://127.0.0.1:3000, and choose a PIN.
5. Go to **Connections → Add a Connection**. In Sandbox, pick any bank and log in with `user_good` / `pass_good`.

### Keep it running in the background

Leafly syncs when you open it, every hour while it's running, and whenever you click **Sync now**. To have it start at every login without a window:

- `pnpm startup:install` adds a Windows scheduled task named **Leafly** and starts it. It builds the app the first time, picks the first free port from 3000 up, and writes its address to `data/url.txt`. Logs go to `data/leafly.log`.
- `pnpm startup:uninstall` removes the task.
- `pnpm start:local` does the same thing once, in the current terminal.

The hourly Sync runs only while the PC is awake; the first one after waking catches up.

`pnpm test` runs the tests. One of them links a real Plaid Sandbox Connection when `.env.local` has Sandbox keys, and it never runs against Production.

## Privacy

This repository contains code only. All personal data (the database, API keys, investment policy, and categorization rules) lives in a gitignored `data/` folder on the owner's machine.

## License

[MIT](LICENSE)
