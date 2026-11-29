# Claude proposes, the owner decides

Claude can read the owner's data and write Proposals, and that is all it can do. It has no tool that places an Order, changes the IPS, or adds or removes a Connection. Those actions happen only in the app's own code, after the owner enters the PIN. Proposals may suggest anything, including options and crypto, for learning. Only Actionable proposals (stocks, ETFs and mutual funds as Limit orders that fit the IPS) can receive an Approval. That rule is enforced in code, not in prompts.

## Consequences

- Any new Claude tool must be read-only, or must write nothing but a Proposal or a suggested Policy revision.
- An Approval produces an Order ticket. A later integration with a broker's trading API can place the Order after Approval, but never before it.
