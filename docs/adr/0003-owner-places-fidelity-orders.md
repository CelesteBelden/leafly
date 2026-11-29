# The owner places Fidelity orders by hand

Fidelity and Vanguard offer no official trading API to retail investors, and aggregators such as SnapTrade connect to both read-only. No 401(k) or HSA has a trading API at all. So an Approval produces an Order ticket that the owner places at Fidelity, and Reconciliation matches it to the Fill seen in a later Sync.

## Considered Options

- **Unofficial Fidelity automation** (reverse-engineered Trader+ API, browser automation): rejected permanently. These tools are unsupported, break without notice, may violate Fidelity's terms, and handle real money.
- **One-tap Approval through a broker with an official API** (Schwab, Interactive Brokers, Alpaca): a later goal, if a personal brokerage account is ever opened at one of them.
