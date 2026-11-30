# Claude suggests Goals, and the owner accepts them

The owner works out Goals with Claude in the AI panel and wants Claude to submit each agreed Goal rather than retype it. ADR-0002 limited Claude's writes to Proposals and suggested Policy revisions, and ADR-0009 made every MCP tool read-only.

Claude may now also write a Suggested goal, through a single MCP tool, `suggest_goal`. App code validates the measure, the Accounts and Category it names, the target and the Target date, then stores it with the status `suggested`. Leafly tracks it only after the owner accepts it, in the AI panel or on the Goals page. The owner can also reject it. Claude can't accept, change or remove a Goal.

Accepting needs no PIN. A Goal only measures. It never moves money, changes the IPS or touches a Connection, the same as a Budget or a Categorization rule.

## Consequences

- `suggest_goal` is the only MCP tool that writes. Every other tool still only reads, and any new writing tool needs its own ADR.
- A Suggested goal is data, not an instruction. Its name and reasoning are shown as text, and its numbers are checked in code before it's stored.
- Claude is told to base targets on the owner's own figures (spending, Cash flow, balances, amounts owed) rather than industry rules of thumb, and to say how the owner's numbers differ when it mentions one.
