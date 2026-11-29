# Postgres through PGlite locally, Neon later

The app runs on the owner's PC today, but may later be deployed to Vercel with its database on Neon. We use Postgres from day one, embedded through PGlite with Drizzle, instead of SQLite. A later move to the cloud then means changing the connection string rather than porting the schema and queries to a different database.

## Considered Options

- **SQLite**: simpler locally, but Drizzle's SQLite and Postgres schemas differ, so moving to the cloud would mean a migration.
- **Postgres in Docker**: the same database, but it adds a daemon to install and keep running on a desktop.
