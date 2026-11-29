# Plaid Trial plan for bank and investment data

Live bank transactions are the app's non-negotiable requirement: if statements have to be exported and re-imported, the app isn't worth using. We use Plaid's Trial plan (personal use, free, up to 10 production Connections, open to US teams created after 2026-04-15) for both bank and investment data, and request 24 months of history on every Connection, since history depth is fixed when a Connection is created.

## Considered Options

- **SimpleFIN Bridge** ($15/yr): rejected because it reportedly refreshes about once every 24 hours and can't be forced, which is too close to manual re-importing.
- **Plaid paid plans**: unnecessary for one owner with fewer than 10 Institutions.

## Consequences

- Only 10 Connections are available. Removing a Connection and linking it again uses up another one, so test against Plaid's sandbox, never production.
- Moving off the Trial plan to paid Production is one-way.
