CREATE TABLE "expected_merchants" (
	"plaid_env" text NOT NULL,
	"merchant_key" text NOT NULL,
	"up_to" numeric(19, 4) NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expected_merchants_plaid_env_merchant_key_pk" PRIMARY KEY("plaid_env","merchant_key")
);
--> statement-breakpoint
CREATE TABLE "unusual_charges" (
	"transaction_id" text PRIMARY KEY NOT NULL,
	"plaid_env" text NOT NULL,
	"unfamiliar" boolean NOT NULL,
	"over_threshold" boolean NOT NULL,
	"flagged_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expected_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "unusual_charges" ADD CONSTRAINT "unusual_charges_transaction_id_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."transactions"("id") ON DELETE no action ON UPDATE no action;