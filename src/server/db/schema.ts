import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** App-wide key-value settings, such as the PIN hash or Sync cursors. */
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
