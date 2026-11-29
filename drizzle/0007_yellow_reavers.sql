ALTER TABLE "transactions" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "category_override" text;--> statement-breakpoint
-- Start every Transaction with Plaid's category, labelled as categoryLabel() does: FOOD_AND_DRINK -> "Food and drink".
UPDATE "transactions" SET "category" = upper(left("plaid_category_primary", 1)) || lower(replace(substr("plaid_category_primary", 2), '_', ' ')) WHERE "plaid_category_primary" IS NOT NULL;
