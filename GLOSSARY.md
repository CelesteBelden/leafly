# Leafly

A personal finance app for one owner. It brings every account's transactions and holdings into one place, teaches the financial concepts behind them, and uses Claude to analyse the portfolio and draft proposals that the owner decides on.

Terms here are the official financial terms the app uses everywhere: in the UI, in hover explanations, and in Claude's instructions.

## Institutions and accounts

**Institution**:
A bank or brokerage that holds accounts, such as Columbia Bank or Fidelity.
_Avoid_: provider, bank (when brokerages are included)

**Account**:
One financial account at an Institution: checking, savings, credit card, 401(k), HSA, or brokerage.
_Avoid_: wallet

**Connection**:
Leafly's authorised link to one Institution, through which all of that Institution's Accounts are synced.
_Avoid_: Item, link, integration

**Re-authentication**:
Logging in to an Institution again to restore a Connection that has stopped syncing.
_Avoid_: relink, reconnect

**Sync**:
Pulling the latest Transactions, Balances, and Holdings for every Connection into Leafly.
_Avoid_: refresh, import

**Current balance**:
The total money in an Account, including Pending transactions.

**Available balance**:
The money that can be spent or withdrawn right now, after holds and Pending transactions.

## Transactions and spending

**Transaction**:
A single movement of money into or out of an Account.
_Avoid_: payment, charge (when meaning any Transaction)

**Pending transaction**:
A Transaction the Institution has authorised but not settled; its amount or merchant may still change.

**Posted transaction**:
A Transaction that has settled and is final.
_Avoid_: cleared transaction

**Removed transaction**:
A Transaction the Institution has withdrawn or replaced (for example, a Pending transaction superseded by its Posted transaction). It is kept in history and hidden from views.
_Avoid_: deleted transaction

**Category**:
The spending or income type assigned to a Transaction, such as Groceries or Salary.
_Avoid_: tag, label

**Categorization rule**:
An owner-approved pattern that assigns a Category to every matching Transaction.
_Avoid_: filter, auto-tag

**Suggested rule**:
A Categorization rule Claude drafted from the owner's Transactions. It applies only once the owner accepts it.

**Recurring charge**:
A Transaction that repeats on a regular schedule; a subscription is one kind.
_Avoid_: subscription (when meaning all Recurring charges)

**Unusual charge**:
A Transaction outside the owner's normal pattern: an unfamiliar merchant, or an amount above a set threshold.

**Cash flow**:
Income minus spending over a period.

**Net worth**:
Total assets minus total liabilities across all Accounts.

**Budget**:
A spending limit for a Category over a period.

## Investments

**Security**:
A tradable financial instrument: a share of a stock, a bond, or a share of a Fund.
_Avoid_: asset, investment (too vague)

**Ticker symbol**:
The short code that identifies a Security on an exchange, such as VTI.

**Holding**:
The quantity of one Security held in one Account.
_Avoid_: position

**Portfolio**:
All Holdings across all Accounts, viewed together.

**Asset class**:
A group of investments with similar risk and behaviour: stocks (equities), bonds (fixed income), cash and cash equivalents, real estate, commodities, and crypto.
_Avoid_: avenue, investment type, category

**Fund**:
A pooled investment that holds many Securities and is bought as one. ETFs, mutual funds, and target-date funds are kinds of Fund. A Fund is a wrapper, not an Asset class.

**ETF (exchange-traded fund)**:
A Fund that trades on an exchange throughout the day, like a stock.

**Mutual fund**:
A Fund bought and sold once per day at its end-of-day price.

**Target-date fund**:
A Fund that shifts from stocks toward bonds as a chosen retirement year approaches.

**Expense ratio**:
The yearly fee a Fund charges, as a percentage of the money invested in it.

**Look-through allocation**:
The split of a Fund's value across Asset classes according to what the Fund holds.

**Asset allocation**:
How the Portfolio's value is split across Asset classes, counting each Fund by its Look-through allocation.

**Target allocation**:
The Asset allocation the Investment Policy Statement aims for.

**Drift**:
The gap between the current Asset allocation and the Target allocation.

**Rebalancing**:
Buying and selling Securities to bring the Asset allocation back to the Target allocation.

**Concentration risk**:
The risk of having too much of the Portfolio in a single Security, sector, or Asset class.

**Investment Policy Statement (IPS)**:
The owner's written investing rules (Target allocation, risk tolerance, and exclusions) that every Proposal must follow.
_Avoid_: active rules, settings, strategy

**Policy revision**:
A change to the IPS, shown as a before-and-after comparison and approved with the PIN.

**Suggested Policy revision**:
A Policy revision Claude drafted with the owner, including their first IPS. It changes the IPS only once the owner saves it with the PIN.

**Strategy**:
A named, well-known investing approach, such as the three-fund portfolio or dividend growth. The owner can explore one or adopt it as the basis of the IPS.
_Avoid_: policy (that is the IPS)

**Three-fund portfolio**:
A Strategy that holds just three broad index Funds: US stocks, international stocks, and bonds.

**60/40 portfolio**:
A Strategy that keeps 60% in stocks and 40% in bonds, rebalancing back to that split.

**All-weather portfolio**:
A Strategy that spreads money across stocks, bonds, gold and commodities so that no single economic season hurts it badly.

**Dividend growth**:
A Strategy that holds stocks of companies that pay dividends and have raised them for many years.

## Proposals and orders

**Proposal**:
Claude's suggestion of one or more trades, with reasoning that cites the IPS. A Proposal is only a suggestion, never an Order. Its status is one of: proposed, approved, filled, rejected, expired, or unmatched.
_Avoid_: recommendation, trade, order

**Actionable proposal**:
A Proposal that fits the IPS and contains only stocks or ETFs as Limit orders, or mutual funds at their end-of-day price, so it can receive an Approval.

**Educational proposal**:
A Proposal involving anything else, such as options, margin, short selling, or crypto. It is shown for learning only and cannot receive an Approval.

**Approval**:
The owner's PIN-confirmed decision to act on an Actionable proposal. An Approval produces an Order ticket.
_Avoid_: execution, confirmation

**Order ticket**:
The exact details for placing an Order at the brokerage: Ticker symbol, buy or sell, quantity, order type, and limit price.

**Order**:
An instruction, placed at a brokerage, to buy or sell a Security. Only the owner places Orders.
_Avoid_: trade (when meaning the instruction)

**Limit order**:
An Order to buy or sell at a set price or better.

**Market order**:
An Order to buy or sell immediately at the best price available.

**Fill**:
The completed execution of an Order at the brokerage.
_Avoid_: execution

**Reconciliation**:
Matching an Approval's Order ticket to the Fill found in a later Sync.

**Expired proposal**:
A Proposal past the end of the next trading day after it was made, when its prices are too stale to act on.

**Unmatched approval**:
An Approval with no matching Fill found within 3 trading days.

## Goals

**Goal**:
A target for one measure of the owner's finances, such as the balance of chosen Accounts, an amount owed, or Net worth, with an optional Target date. Leafly tracks its progress from synced data.
_Avoid_: objective, milestone

**Suggested goal**:
A Goal Claude drafted from the owner's own numbers. Leafly tracks it only once the owner accepts it.

**Target date**:
The date by which a Goal should be reached.
_Avoid_: deadline

**Emergency fund**:
Cash set aside for unexpected costs, such as losing a job or a large repair, measured by how many months of spending it would cover.
_Avoid_: rainy-day fund

**Savings rate**:
The share of income kept rather than spent over a period: Cash flow divided by income.

## Learning

**Concept card**:
A short explanation shown the first time the owner meets a glossary term in the app.

**Lesson**:
A full explanation of one concept, in a fixed order: TL;DR, an explain-like-I'm-5 analogy, a diagram, what it means for the owner's own numbers, and a Knowledge check.

**Knowledge check**:
A three-question quiz at the end of a Lesson.

**Level**:
The owner's progress in one learning topic, earned through Knowledge checks.
_Avoid_: score, grade

## Safety

**PIN**:
The owner's six-digit secret code, required for an Approval, a Policy revision, and for adding or removing a Connection.
_Avoid_: password, passcode
