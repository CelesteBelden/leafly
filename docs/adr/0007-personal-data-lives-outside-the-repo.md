# Personal data lives outside the repo

The repository is public, but the app holds the owner's real financial life. Everything personal lives in a gitignored `data/` folder: the database, `.env`, the IPS (`investment-policy.md`) and Categorization rules. The repo carries a fake `*.example` version of each. Test fixtures and screenshots use only Plaid sandbox data, and gitleaks runs as a local pre-commit hook.
