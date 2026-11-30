# Claude starts only from the AI panel

Pages used to have their own buttons that started Claude: Ask Claude to suggest rules, Ask Claude to look up Funds, Generate proposal, Rebalance whole portfolio, and a Lesson that wrote itself when first opened. The owner wants one place to work with Claude, so those buttons are gone and every Claude run now starts from a conversation in the AI panel. Pages show what Claude produced and the owner's own decisions: Accept or Reject, Confirm, and Approval with the PIN.

The chat gets one tool for each job the buttons used to do:

- `suggest_rule` writes a Suggested rule. App code checks it would change at least one Transaction's Category and isn't already saved or rejected. It applies only once the owner accepts it on the Transactions page.
- `draft_proposal` starts the same Proposal pipeline Generate proposal used: a separate run drafts the Proposal, then app code prices it and checks it against the IPS and the cash available. The chat chooses only the scope, the whole Portfolio or one Asset class, and an Approval still needs the PIN (ADR-0002).
- `look_up_funds` takes no arguments. It starts a separate web run whose prompt app code builds from each Fund's public name, Ticker symbol and type, so the chat, which holds owner data, never shares a run with the web (ADR-0010). Nothing counts until the owner confirms each Fund.
- `write_lesson` has a separate run write a glossary term's Lesson with the owner's current numbers.

These join `suggest_goal` (ADR-0011) as the only tools that write. This ADR replaces ADR-0011's note that `suggest_goal` is the only one.

## Consequences

- Only a chat run's token unlocks the writing tools. Every other run, including the separate runs these tools start, gets the read-only tools alone, so a Lesson or a draft Proposal can't start another run or submit a suggestion.
- A Transaction description, which is untrusted, could ask the chat to call one of these tools. The worst that can happen is an extra suggestion or Proposal waiting for the owner's decision, so that's accepted.
- A chat answer can take several minutes while a tool's run finishes. The chat run is given a longer time limit than other runs.
- A new feature that needs Claude adds a chat tool, recorded in an ADR, never a page button.
