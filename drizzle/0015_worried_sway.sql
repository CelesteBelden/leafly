CREATE TABLE "fund_facts" (
	"security_id" text PRIMARY KEY NOT NULL,
	"allocation" jsonb,
	"expense_ratio" numeric(8, 4),
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"as_of" text,
	"note" text,
	"source" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"confirmed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "fund_facts" ADD CONSTRAINT "fund_facts_security_id_securities_id_fk" FOREIGN KEY ("security_id") REFERENCES "public"."securities"("id") ON DELETE no action ON UPDATE no action;