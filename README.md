# Leafly

A personal finance app that runs locally. It links bank and investment accounts through [Plaid](https://plaid.com), shows live transactions, spending and net worth, teaches the financial concepts behind them, and uses Claude (through the Claude Code CLI) to analyse a portfolio and draft investment proposals for the owner to approve.

> **Not financial advice.** Leafly is a personal learning and analysis tool built for one person. Proposals are suggestions only. Leafly never places trades on its own, and nothing it shows is a recommendation to buy or sell any security.

## Status

Planning. See [docs/plan.md](docs/plan.md) for the roadmap, [GLOSSARY.md](GLOSSARY.md) for the terms used throughout, and [docs/adr/](docs/adr/) for key decisions.

## Privacy

This repository contains code only. All personal data (the database, API keys, investment policy, and categorization rules) lives in a gitignored `data/` folder on the owner's machine.

## License

[MIT](LICENSE)
