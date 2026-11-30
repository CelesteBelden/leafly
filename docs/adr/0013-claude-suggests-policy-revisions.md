# Claude drafts the IPS with the owner, and only the owner saves it

The owner is learning finance and wants to work out their IPS with Claude over time, not fill in a form once. ADR-0002 already let Claude write a suggested Policy revision, but it had no tool for one. Now the AI panel's chat has two, following ADR-0012:

- `draft_initial_ips` is for IPS onboarding, and only while there's no IPS. Claude goes through each part with the owner in order: Goals, Time horizon, Risk tolerance, Target allocation, Limits, Rules and Exclusions. For each one it explains the term with the owner's own figures and offers choices with their trade-offs, then waits for the owner's answer. The tool takes structured answers, and app code writes the Markdown, so the first IPS always parses.
- `suggest_policy_revision` takes the whole revised text of an existing IPS, plus a note on what changed and why. A read-only `get_ips` tool lets Claude see the current IPS and its history first.

Both store a Suggested Policy revision and change nothing else. The Policy page shows it with the before-and-after comparison, and the owner saves it with the PIN or rejects it. Saving goes through the same Policy revision path as the owner's own edits, so every version stays in the history.

## Consequences

- One Suggested Policy revision waits at a time. A newer one supersedes the earlier one.
- Each suggestion remembers the IPS it was drafted against. If the owner changes the IPS before deciding, saving the suggestion is refused, so it can't undo their change.
- Claude is told that an IPS holds steady through the news and is revised when the owner's life or understanding changes. That rule lives in the prompt, not in code.
- Leafly still checks one Target allocation for the whole Portfolio. Differences between Accounts are written into the IPS's Goals.
