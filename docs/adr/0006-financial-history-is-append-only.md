# Financial history is append-only

Plaid keeps only a rolling window of history and sometimes tells clients to remove Transactions, for example when a Pending transaction becomes Posted. Leafly never hard-deletes financial records. A Removed transaction is marked and hidden, and every raw payload Plaid returns is stored. History older than Plaid's window therefore stays complete, and any sync bug can be traced and replayed.
