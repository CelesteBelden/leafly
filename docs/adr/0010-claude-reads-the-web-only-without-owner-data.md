# Claude reads the web only in runs that hold no owner data

A Fund's Look-through allocation and Expense ratio come from its public factsheet (ADR-0008), so Claude needs WebSearch and WebFetch to find them. A web page can carry instructions aimed at Claude, and WebFetch can send data out in the address it fetches. A run that can both read the owner's data and fetch arbitrary pages could be steered into leaking that data.

So the AI runner has two kinds of run, and never mixes them:

- **Owner-data runs** (the AI panel, Lessons, rule suggestions) get only Leafly's read-only tools, and no web access (ADR-0009).
- **Web runs** get only WebSearch and WebFetch, with no Leafly tools, an empty MCP configuration and no run token, and a short system prompt of their own. Their prompt holds only public facts: a Fund's name, Ticker symbol and type. Holdings, values and Account names never go in it.

## Consequences

- What a web run returns is untrusted. It comes back as structured data that app code validates (percentages must add up to 100, an Expense ratio between 0 and 5%, source links must be web addresses), and nothing counts until the owner confirms it (ADR-0002).
- A future feature that needs both the owner's data and the web must be split into a web run that gathers public facts and an owner-data run that applies them.
