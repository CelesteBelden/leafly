# Plaid coverage for Fidelity and Columbia Bank, Trial plan limits, and quote APIs

Researched 2026-11-28 for roadmap step 1 (issue #10, "Link Columbia Bank and Fidelity in production"). Terms follow [GLOSSARY.md](../../GLOSSARY.md). Plaid's own word for a Connection is "Item"; it appears here only inside quotes from Plaid or in API names.

## TL;DR

1. **Fidelity:** Plaid supports Fidelity as a single Institution record, `ins_12` "Fidelity". It supports Investments, Transactions, Balance and Liabilities. Fidelity is an OAuth Institution: the owner logs in on Fidelity's own site, and consent must be refreshed every 12 months. Fidelity says nearly all third-party data sharing now goes through its own APIs. No primary source links Plaid's Fidelity connection to Akoya. Plaid lists no separate NetBenefits Institution. No primary source confirms that workplace accounts (the 401(k) and the HSA) come through this Connection, or that every Holding comes through. This can only be checked in Production, because Sandbox cannot reproduce Fidelity's own login flow.
2. **Columbia Bank:** Plaid supports it. In Plaid's coverage file (generated 2026-10-16) there are six "Columbia Bank - …" records and no "Umpqua" record at all. All of them support Transactions and Balance. The file does not say which records belong to the Pacific Northwest bank and which to the New Jersey Columbia Bank. It also does not say whether they use OAuth. Both are **unconfirmed**. To settle them, call `/institutions/search` with metadata and check whether each record's `url` is columbiabank.com or columbiabankonline.com, and read its `oauth` flag.
3. **Trial plan:** Investments is included, along with Investments Refresh. So are Transactions (with Transactions Refresh), Balance, Auth, Identity, Assets, Liabilities and Statements. Every other product is excluded. Plaid documents no API-call limits specific to the Trial plan. The cap is 10 Production Connections, and removing a Connection does not free a slot. `/transactions/sync` and `/transactions/refresh` follow the standard Production rate limits.
4. **OAuth on localhost:** In Production, a `redirect_uri` must use HTTPS. `http://localhost` is allowed only in Sandbox. On desktop web, Link opens the bank's login in a popup whether or not a `redirect_uri` is set, and Plaid says OAuth "will function properly on web" without one. **Leafly should not send a `redirect_uri`.**
5. **Quotes:** Finnhub's free plan costs $0, is licensed for personal use, and allows 60 calls per minute (plus a 30 calls per second cap that applies to every plan). It gives "real-time quote data for US stocks" and a WebSocket stream for 50 symbols. Its terms forbid redistribution and set no attribution requirement. ETF coverage is not stated (**unconfirmed**; test with VTI). Among the free alternatives, Alpha Vantage and Massive serve end-of-day data only. Twelve Data's free plan is licensed for non-display use only. The next best is Tiingo, though whether its free plan includes IEX real-time data is **unconfirmed**. **Recommendation: Finnhub.**

---

## 1. Fidelity NetBenefits 401(k) and HSA through Plaid

### Is Fidelity supported?

- **Yes.** Plaid's August 2026 product update says: "Fidelity is now supported across Link, /institutions/get, and Dashboard." It adds that customers "can request access directly in the Dashboard (OAuth Institution tab → Request access)". [Plaid Product Updates, August 2026](https://plaid.com/blog/product-updates-august-2026/)
- Plaid's US coverage file has exactly one Fidelity Investments record: `ins_12,Fidelity`. Its flags are `investments=1`, `transactions=1`, `balance=1`, `liabilities=1`, `auth=1` and `statements=0`. Every other "Fidelity …" row in the file is an unrelated bank, such as Fidelity Bank (TX) or Fidelity & Guaranty Life. **No row contains "NetBenefits".** [Plaid US coverage CSV](https://plaid.com/documents/us_institution_coverage.csv) (file header: "Generated on: 2026-10-16"), linked from the [Coverage Explorer](https://plaid.com/docs/institutions/). Plaid notes that "This table is not updated in real time; for the most up to date data, use /institutions/get or the Institutions page in the Dashboard."
- An archived copy of the same CSV (generated 2026-08-12) shows the same `ins_12` row. [Wayback Machine snapshot, 2026-09-08](https://web.archive.org/web/20260908093340/https://plaid.com/documents/us_institution_coverage.csv)

### Access on the Trial plan

- The 2026-05-20 changelog entry says: "Trial plan customers can now get immediate access to all OAuth institutions." [Plaid changelog](https://plaid.com/docs/changelog/)
- The billing docs say that once you upgrade off the Trial plan, "you may also need to request access to Fidelity in order to add additional Items at that institution." Requesting and checking access "can both be done via the Dashboard OAuth institutions page." [Plaid billing: Trial plan limitations](https://plaid.com/docs/account/billing/)
- For comparison, paid plans are slower. Customers on Growth or Custom plans get Fidelity "approximately 4 weeks after Production access has been granted". Customers on Pay-as-you-go plans "must manually request access to Fidelity". [Plaid Investments overview](https://plaid.com/docs/investments/) and [changelog, 2026-09-11](https://plaid.com/docs/changelog/)
- **Unconfirmed:** whether Fidelity is enabled the moment the Trial plan is approved, or needs a click on "Request access". To settle it, open the Dashboard's OAuth institutions page after signup and check Fidelity's status before linking.

### OAuth or an API agreement (Akoya)?

- **OAuth.** Plaid's OAuth guide names Fidelity twice. It is one of the institutions that "may take longer" to enable after registration. It is also on the list of institutions that need periodic consent refresh, and "Consent refresh at these institutions is required every 12 months, unless noted otherwise". No other interval is given for Fidelity. [Plaid OAuth guide](https://plaid.com/docs/link/oauth/)
- **Fidelity's side.** Fidelity Access is Fidelity's "integrated connection" for third-party apps: "With Fidelity Access, you never have to provide your Fidelity username and password to a third party." A data-sharing dashboard lets the owner "remove a third party's authorization." [Fidelity: Fidelity Access and data security](https://www.fidelity.com/security/fidelity-access-data-security)
- Fidelity said on 2024-09-13 that "nearly 100% of consumer-directed data sharing happens through Fidelity's application programming interfaces (APIs)." It is also blocking credential-sharing platforms from employer-sponsored retirement accounts. [Fidelity newsroom: Update on Fidelity's Secure Data Sharing Efforts](https://newsroom.fidelity.com/pressreleases/update-on-fidelity-s-secure-data-sharing-efforts/s/7a30c2e4-f070-4396-b04c-b773678d59f9)
- **Akoya: unconfirmed.** Neither Plaid's docs nor Fidelity's pages say whether Plaid reaches Fidelity directly or through Akoya. Fidelity's pages name no aggregators. [Fidelity: third-party app protection](https://www.fidelity.com/security/third-party-app-protection). For Leafly this makes no practical difference: the owner sees an OAuth login either way.

### Products

| Need | Plaid product / endpoint | Notes | Source |
|---|---|---|---|
| Holdings | Investments, `/investments/holdings/get` | Plaid "checks for updates to investment data at least once per day during market days" | [Investments overview](https://plaid.com/docs/investments/) |
| Investment Transactions | Investments, `/investments/transactions/get` | "up to 24 months" of history | [Investments API](https://plaid.com/docs/api/products/investments/) |
| Balances | `/accounts/get` (cached) or `/accounts/balance/get` (live) | Fidelity has `balance=1` | [Coverage CSV](https://plaid.com/documents/us_institution_coverage.csv) |
| Cash-account Transactions | Transactions | Fidelity has `transactions=1`, but Transactions covers only depository, credit and loan Accounts. For investment Accounts, Plaid says "use Plaid's Investments product." | [Transactions overview](https://plaid.com/docs/transactions/), [Transactions API](https://plaid.com/docs/api/products/transactions/) |

### 401(k), HSA, and known gaps

- **Account types exist.** Plaid's subtypes include `investment → 401k`, "Standard 401(k) retirement account (US)". The HSA has two subtypes: `depository → hsa`, which "can only hold cash", and `investment → hsa`, a "Non-cash tax-advantaged medical Health Savings Account". [Plaid Accounts API: account types](https://plaid.com/docs/api/accounts/). A Fidelity HSA that holds Funds should therefore arrive as an investment Account with Holdings.
- **NetBenefits accounts through `ins_12`: unconfirmed.** No Plaid or Fidelity page says whether workplace accounts serviced on NetBenefits are shared through Fidelity's OAuth consent. Fidelity's third-party page mentions NetBenefits only to say that Full View, Fidelity's own aggregation feature, is unaffected. [Fidelity: third-party app protection](https://www.fidelity.com/security/third-party-app-protection). To settle it, link Fidelity in Production and check whether Fidelity's consent screen lists the 401(k) and the HSA. Sandbox cannot answer this: "Institution-specific OAuth flows can't be tested in Sandbox", and generic Platypus screens appear instead. [Plaid OAuth guide](https://plaid.com/docs/link/oauth/)
- **"The HSA appears under a different Institution."** In Plaid this cannot happen, because there is only one Fidelity record (`ins_12`). If the HSA is shared at all, it arrives in the same Connection as the 401(k).
- **Holdings may lack a Ticker symbol or price.** 401(k) plans often hold collective trusts that are not publicly traded. `ticker_symbol` is "The security's trading symbol for publicly traded securities, and otherwise a short identifier if available". `close_price` is the previous session's close and is null for non-public Securities. `cusip` and `isin` are null unless you hold "A verified CUSIP Global Services license". `tax_lots` is "an empty array when the institution provides no lot-level data". [Plaid Investments API](https://plaid.com/docs/api/products/investments/), [Investments overview](https://plaid.com/docs/investments/)
- **Anecdotal evidence only, not from Plaid.** Quicken users report Fidelity NetBenefits Holdings missing or showing a $0 balance. A Quicken status thread dated 2026-03-30 lists "HSA accounts are not downloading transactions" as an open issue. Quicken uses its own aggregation, not necessarily Plaid's, so this is a warning sign rather than evidence about Plaid. Sources: [Fidelity Holdings Missing from Quicken](https://community.quicken.com/discussion/7938978/fidelity-holdings-missing-from-quicken), [Fidelity NetBenefits shows Zero $0 Balance](https://community.quicken.com/discussion/7941942/fidelity-netbenefits-shows-zero-0-balance), [Fidelity Updates thread](https://community.quicken.com/discussion/7965464/updated-12-19-25-fidelity-updates), [Missing Fidelity HSA Transactions](https://community.quicken.com/discussion/7966515/missing-fidelity-hsa-transactions)

## 2. Columbia Bank (Pacific Northwest)

### The bank's own facts

- The legal name changed from Umpqua Bank to Columbia Bank on 2025-07-01, and the bank calls this "strictly a name change". [Columbia Bank: Umpqua Bank has changed its legal name to Columbia Bank (PDF)](https://www.columbiabank.com/globalassets/media/documents/columbia_bank_dba_umpqua_bank.pdf)
- The unified Columbia brand began on 2025-09-01. [Columbia Bank: completes acquisition of Pacific Premier and unifies Columbia brand](https://www.columbiabank.com/blog/columbia-banking-system-completes-acquisition-of-pacific-premier-bancorp-and-unifies-columbia-brand/)
- Columbia's name-change page reportedly says connected customers need not take any action. It also reportedly tells new connections to choose "Columbia Commercial DC", which looks like a Quicken or QuickBooks Direct Connect listing rather than a Plaid one. [columbiabank.com/name](https://www.columbiabank.com/name/). *Caveat: columbiabank.com returned HTTP 403 to every automated fetch. These two points and the dates above come from search-engine excerpts of the bank's pages; re-read them in a browser.*
- The New Jersey Columbia Bank is a different bank, based in Fair Lawn, NJ, and its website is **columbiabankonline.com**. [Columbia Bank (NJ) branch locations](https://www.columbiabankonline.com/branch-locations)

### Plaid records

All rows come from the [Plaid US coverage CSV](https://plaid.com/documents/us_institution_coverage.csv) generated 2026-10-16:

| institution_id | Name | transactions | balance | auth | investments |
|---|---|---|---|---|---|
| `ins_109619` | Columbia Bank - Personal | 1 | 1 | 1 | 0 |
| `ins_110430` | Columbia Bank - Business & Personal | 1 | 1 | 1 | 1 |
| `ins_120221` | Columbia Bank - Business | 1 | 1 | 1 | 1 |
| `ins_119490` | Columbia Bank - Commercial | 1 | 1 | 1 | 1 |
| `ins_135959` | Columbia Bank - Credit Card | 1 | 1 | 0 | 0 |
| `ins_136364` | Columbia Bank - Commercial Card Program Mgmt | 1 | 1 | 0 | 0 |

- **There is no "Umpqua" record** in the October 2026 file or in the archived August 2026 copy. The legacy listing appears to have been renamed or retired. Plaid warns that "the same institution may have multiple records, each with different institution IDs". [Plaid Institutions API](https://plaid.com/docs/api/institutions/)
- **Which records belong to the Pacific Northwest bank: unconfirmed.** Both banks are named "Columbia Bank", and the CSV has no URL column. To settle it, call `/institutions/search` (query "Columbia Bank", `products: ["transactions"]`, `options.include_optional_metadata: true`). Then check each record's `url`, which is "The URL for the institution's website": columbiabank.com means Pacific Northwest, and columbiabankonline.com means New Jersey. [Plaid Institutions API](https://plaid.com/docs/api/institutions/). The Dashboard Institutions page shows the same information. Whether Sandbox's `/institutions/search` returns real records is also unconfirmed; test it in Sandbox first, which costs no Connections.
- **OAuth: unconfirmed.** The CSV has no OAuth column. The `oauth` field "Indicates that the institution has an OAuth login flow", and it can be true even when non-OAuth logins also work. [Plaid Institutions API](https://plaid.com/docs/api/institutions/). Read it from the same `/institutions/search` call.
- **The credit card is a separate record.** If the owner has a Columbia credit card, it may sit under `ins_135959` rather than the deposit record. In that case it would need its own Connection, which uses a second of the 10 slots. **Unconfirmed**; the `/institutions/search` result and Link's Institution picker will show it.

## 3. Trial plan products and limits

- **Included:** "Assets, Auth, Balance, Identity, Investments (including Investments Refresh), Liabilities, Transactions (including Transactions Refresh), and Statements." [Plaid billing: Trial plans](https://plaid.com/docs/account/billing/)
- **Excluded:** every product not on that list. Plaid Check Consumer Report is explicitly "Not available". [Plaid billing](https://plaid.com/docs/account/billing/)
- **Connection cap:** "Trial plans provide free access to Production for up to 10 Items". [Changelog, 2026-04-16](https://plaid.com/docs/changelog/). Deleting with `/item/remove` does not free slots, and "All access tokens created in Production will count against your Trial plan Item limit." [Plaid billing](https://plaid.com/docs/account/billing/). Past the cap, Plaid returns "Trial connection limit exceeded. Upgrade to Production access to continue adding bank connections." [Plaid rate-limit errors](https://plaid.com/docs/errors/rate-limit-exceeded/)
- **Setup:** "Before creating your first Production Item, complete the Link setup steps in the launch checklist." [Plaid billing](https://plaid.com/docs/account/billing/). OAuth registration requirements, such as the security questionnaire and application display information, are waived: "If you are on a Trial plan, you do not need to complete these requirements until you upgrade to a paid plan." [Plaid OAuth guide](https://plaid.com/docs/link/oauth/)
- **Transactions, `/transactions/sync` and `/transactions/refresh`:** the Trial plan does not restrict them. Plaid's docs state no Trial-specific call limits; the only Trial limit is the 10-Connection cap. [Plaid billing](https://plaid.com/docs/account/billing/), [Plaid rate limits](https://plaid.com/docs/errors/rate-limit-exceeded/). Two notes:
  - The Transactions page calls `/transactions/refresh` an add-on that needs "a product access request". The billing page says the Trial plan includes it. **Unconfirmed** whether it works on Trial without a request; settle it by calling it once on the first Production Connection. [Transactions overview](https://plaid.com/docs/transactions/)
  - Subscription products used during the Trial "start billing when you upgrade". [Plaid billing](https://plaid.com/docs/account/billing/)
- **Standard Production rate limits per Connection:** [Plaid rate limits](https://plaid.com/docs/errors/rate-limit-exceeded/)

  | Endpoint | Per Connection |
  |---|---|
  | `/transactions/sync` | 50 per minute |
  | `/transactions/refresh` | 2 per minute, 120 per hour, 2,880 per day |
  | `/investments/holdings/get` | 15 per minute |
  | `/investments/transactions/get` | 30 per minute |
  | `/investments/refresh` | 1 per minute, 10 per hour, **20 per day** |
  | `/accounts/balance/get` | 5 per minute, 30 per hour |

- **How often Plaid itself updates:** for Transactions, "typically between one and four times per day, depending on the institution". [Transactions overview](https://plaid.com/docs/transactions/). For Investments, "at least once per day during market days". [Investments overview](https://plaid.com/docs/investments/). An hourly Sync without a refresh call will usually find nothing new.
- **History depth:** `days_requested` for Transactions defaults to 90 days, with a maximum of 730 (about 24 months). [Transactions overview](https://plaid.com/docs/transactions/). Investment Transactions return "up to 24 months". [Investments API](https://plaid.com/docs/api/products/investments/)

## 4. OAuth Institutions in a localhost web app

- **Production requires HTTPS.** "Redirect URIs must use HTTPS. The only exception is on Sandbox, where, for testing purposes, redirect URIs pointing to localhost are allowed over HTTP." [Plaid OAuth guide](https://plaid.com/docs/link/oauth/). The `/link/token/create` reference agrees: "When used in Production, must be an https URI", and "any redirect URI must also be added to the Allowed redirect URIs list in the developer dashboard." [Plaid Link API](https://plaid.com/docs/api/link/)
- **The popup works without a redirect URI.** "Desktop web and mobile web integrations will always try to open the OAuth bank's website in a new pop-up window if possible … regardless of whether a `redirect_uri` is provided", and "OAuth flows will function properly on web even if you don't set up a redirect URI." [Plaid OAuth guide](https://plaid.com/docs/link/oauth/)
- **When a redirect URI is still needed:** only for webviews and mobile apps: "Setting a `redirect_uri` is still required for Link web SDK integrations within a mobile application". Desktop web "do[es] not require Link reinitialization by default". [Plaid OAuth guide](https://plaid.com/docs/link/oauth/)
- **Not documented:** what happens if a popup blocker stops the popup. Plaid says only "if possible". Allow popups for `localhost` in the owner's browser.
- **Unconfirmed:** whether the Dashboard accepts `https://localhost` as an allowed redirect URI. Leafly does not need one.
- **Testing in Sandbox:** "You can test OAuth in Sandbox even if Plaid has not yet enabled OAuth flows for your account", using the Platypus OAuth Bank (`ins_127287`). [Plaid OAuth guide](https://plaid.com/docs/link/oauth/)

## 5. Quotes for Proposals

### Finnhub free plan

- **Price, licence and limit:** the free column of Finnhub's pricing table reads "$0/month", "Personal Use. Terms apply", and "60 API calls/minute". It includes US market data and "Websocket: 50 symbols". OHLC candles, tick data and international data are paid features. [Finnhub pricing](https://finnhub.io/pricing). *The page renders in JavaScript, so these values were read from the page's own script bundle.*
- **Hard cap on every plan:** "On top of all plan's limit, there is a 30 API calls/ second limit." When either limit is exceeded, "you will receive a response with status code 429." [Finnhub rate limits](https://finnhub.io/docs/api/rate-limit)
- **Quote endpoint:** "Get real-time quote data for US stocks. Constant polling is not recommended. Use websocket if you need real-time updates." The endpoint is not marked premium. The response includes `c` (current price), `pc` (previous close) and `t` (a timestamp), which covers the Proposal rule to record a quote and when it was taken. [Finnhub /quote](https://finnhub.io/docs/api/quote)
- **WebSocket:** titled "Realtime streaming for US Full SIP, LSE, Forex and Crypto". [Finnhub WebSocket trades](https://finnhub.io/docs/api/websocket-trades). **Unconfirmed** whether free REST quotes are full-SIP or come from a narrower feed. The docs don't say, and for a Limit-order price on liquid ETFs the difference is small.
- **Permitted use:** "All plan listed on Finnhub website is strictly for personal use unless explicitly stated otherwise." The terms also forbid redistributing "data or derived results … with anyone or any 3rd party". Personal plans are closed to securities professionals and to business use. Finnhub signs a non-professional subscriber agreement on the user's behalf, and "All data must be deleted should your subscription to that data ends." [Finnhub terms of service](https://finnhub.io/terms-of-service). A single owner using quotes only on their own PC fits these terms. The later cloud version would still serve only that owner, but any sharing of Proposals beyond the owner would breach the redistribution clause.
- **Attribution:** none required in the terms or on the pricing page. [Finnhub terms](https://finnhub.io/terms-of-service)
- **ETFs and Mutual funds: unconfirmed.** The `/quote` docs say "US stocks". Test with VTI and with a Fidelity Mutual fund ticker such as FXAIX after getting a free key. Mutual funds price once a day anyway, so for them Plaid's `close_price` is the right figure.

### Free alternatives

| Provider | Free limits | Freshness | Licence | Fit |
|---|---|---|---|---|
| **Tiingo** Starter | 50 requests/hour, 1,000/day, 500 unique symbols/month | IEX feed; `tngoLast` is "a real-time reference price". **Unconfirmed** whether the free plan includes it. | "Internal Use Only" ("you may not display or share the data with another person or organization") | **Next best**, if IEX is included on free |
| Twelve Data Basic | 8 credits/minute, 800/day | "Real-time US equities and ETFs" | "Internal non-display usage". The terms define non-display as "any use of Data that does not involve displaying the Data to natural persons". Display starts at Grow ($29/month). | Free plan can't legally be shown on a Proposal |
| Alpha Vantage | 25 requests/day | Free quotes are "updated at the end of each trading day"; real-time and delayed are premium | Accepting the terms is required | Too stale |
| Massive (formerly Polygon.io) Stocks Basic | 5 calls/minute, 2 years of history | "The free tier is end-of-day." | "Individual use" | Too stale |

Sources: [Tiingo pricing](https://www.tiingo.com/about/pricing), [Tiingo IEX docs](https://www.tiingo.com/documentation/iex), [Twelve Data pricing](https://twelvedata.com/pricing), [Twelve Data terms](https://twelvedata.com/terms), [Alpha Vantage support](https://www.alphavantage.co/support/), [Alpha Vantage docs](https://www.alphavantage.co/documentation/), [Massive stocks](https://massive.com/stocks), [Massive pricing](https://massive.com/pricing)

### Recommendation: Finnhub

- It is the only free plan with documented real-time US quotes, a licence that allows showing them to the owner, and enough headroom: 60 calls/minute against a Proposal's handful of Ticker symbols.
- It needs no attribution, and its timestamp field covers the Proposal rule.
- Keep the quote provider behind one small interface, as the plan already does for other swappable modules. If Finnhub turns out not to cover ETFs, Tiingo can take its place.
- Use Plaid's `close_price` for valuation, as the plan says. For Mutual funds, also use it in Proposals, because their real price is the end-of-day NAV.

---

## Implications for Leafly

### Changes to the plan

- **Open research questions in `docs/plan.md`:** answered here, except for the items marked unconfirmed. Suggested replacement: "Fidelity and Columbia Bank are supported; NetBenefits coverage and Columbia's OAuth status are verified at link time (see docs/research/plaid-fidelity-and-quotes.md)."
- **No `redirect_uri` anywhere.** Link opens OAuth logins in a popup on desktop. This keeps Sandbox and Production identical and avoids the Production HTTPS rule.
- **No webhooks are needed, but polling is.** A local app can't receive webhooks. On `/investments/transactions/get`, `async_update` "is ignored for Plaid teams created on or after November 18, 2026", so extraction is always asynchronous for a new team. [Investments API](https://plaid.com/docs/api/products/investments/). On first Sync, poll until data arrives. For Transactions, watch `transactions_update_status` on `/transactions/sync` until it reaches `HISTORICAL_UPDATE_COMPLETE`. [Transactions API](https://plaid.com/docs/api/products/transactions/)
- **The hourly Sync should not call `/investments/refresh` every hour.** The cap is 20 per day per Connection. Call it from the Sync button and before Generate proposal. `/transactions/refresh`, at 120 per hour, can run hourly.
- **Re-authentication:** Fidelity requires OAuth consent refresh every 12 months. Plan for a Windows notification when Plaid reports the Connection needs Re-authentication.
- **ADR-0008 (Look-through allocation):** 401(k) Holdings may have no public Ticker symbol, `close_price` or CUSIP. The Investments tab needs a fallback that uses the institution-reported value and a manual Asset class mapping for such Securities.
- **ADR-0001:** still holds. Add one consequence: OAuth registration is waived on the Trial plan but becomes mandatory on upgrade, along with the Fidelity access request.

### Changes to issue #10 ("Link Columbia Bank and Fidelity in production")

1. **Do the Sandbox and Dashboard checks before spending any of the 10 Connections:**
   - Confirm Fidelity's status on the Dashboard OAuth institutions page, and request access if it shows a button.
   - Run `/institutions/search` for "Columbia Bank" with `include_optional_metadata` (and the Dashboard Institutions page). Record the `institution_id`, `url` and `oauth` flag of the record whose `url` is columbiabank.com, and find out whether the credit card is a separate record.
2. **Use separate link-token settings per Institution.** `products` filters both Institutions and Account types, and Transactions doesn't cover investment Accounts. [Plaid Link API](https://plaid.com/docs/api/link/)
   - **Columbia Bank:** `products: ["transactions"]` with `transactions.days_requested: 730`.
   - **Fidelity:** `products: ["investments"]`. Optionally add `required_if_supported_products: ["transactions"]` for a Fidelity cash account. Putting `transactions` in `products` risks hiding the 401(k) and the HSA in Link.
3. **Connection budget:** Columbia deposit accounts use one, Fidelity one, and a Columbia credit card possibly one more, leaving 7 or 8. Never relink to retry: use Link's update mode on the existing Connection, because each new access token costs a slot permanently.
4. **Acceptance checks after linking Fidelity:**
   - The 401(k) (`investment/401k`) and the HSA (`investment/hsa`, or `depository/hsa` for cash) both appear.
   - Holdings totals match NetBenefits to the cent.
   - Every Holding has a Security, and those without a Ticker symbol are listed for manual mapping.
   - Investment Transactions go back about 24 months.
   - If the 401(k) or HSA is missing, check Fidelity's data-sharing dashboard first (Fidelity Access). Then contact Plaid support with the `item_id`. Don't relink.
5. **Allow popups for `http://localhost`** in the owner's browser before linking.

### Still to verify

| Question | How to settle it |
|---|---|
| Does Fidelity's consent screen include NetBenefits 401(k) and HSA accounts? | Production link of `ins_12` (can't be tested in Sandbox) |
| Is Fidelity enabled immediately on Trial approval? | Dashboard OAuth institutions page after signup |
| Which "Columbia Bank" record is the Pacific Northwest bank, and is it OAuth? | `/institutions/search` with metadata (`url`, `oauth`); Dashboard Institutions page |
| Does Sandbox `/institutions/search` return real Institutions? | Call it in Sandbox |
| Is the Columbia credit card a separate Institution record? | Same search, plus Link's picker |
| Does `/transactions/refresh` work on Trial without a product access request? | Call it once on the first Production Connection |
| Does Finnhub `/quote` cover ETFs (VTI) and Mutual funds (FXAIX)? | Free Finnhub key, two calls |
| Does Tiingo's free plan include IEX real-time? | Free Tiingo key, one `/iex` call (only if Finnhub fails) |
| Do Columbia Bank's own pages say what this doc attributes to them? | Read columbiabank.com/name in a browser (it blocked automated fetches) |

## Update 2026-11-28: institution search results

Ran `/institutions/search` with `include_optional_metadata: true` using Sandbox keys. Sandbox returns Plaid's real institution metadata and uses no Connections, which settles the "Does Sandbox `/institutions/search` return real Institutions?" question: **yes**.

| institution_id | Name | url | oauth | Bank |
|---|---|---|---|---|
| `ins_110430` | Columbia Bank - Business & Personal | columbiabank.com | **true** | **Pacific Northwest: link this one** |
| `ins_135959` | Columbia Bank - Credit Card | columbiabank.com | false | Pacific Northwest credit cards (a separate Connection) |
| `ins_119490` | Columbia Bank - Commercial | columbiabank.com | true | Pacific Northwest, commercial |
| `ins_136364` | Columbia Bank - Commercial Card Program Mgmt | columbiabank.com | false | Pacific Northwest, commercial cards |
| `ins_109619` | Columbia Bank - Personal | columbiabankonline.com | false | **New Jersey: not this one, despite the name** |
| `ins_120221` | Columbia Bank - Business | columbiabankonline.com | true | New Jersey |
| `ins_12` | Fidelity | fidelity.com | **true** | Fidelity: Investments, Transactions, Balance |

- The Pacific Northwest personal record is `ins_110430`. It uses OAuth (the bank's own login page in Link's popup) and supports `transactions` and `transactions_refresh`.
- There is still no "Umpqua" record.
- A Columbia credit card needs its own Connection (`ins_135959`, no OAuth), using another of the 10.
- Still unconfirmed, and only a Production link can tell: whether Fidelity's consent screen includes the NetBenefits 401(k) and HSA.
