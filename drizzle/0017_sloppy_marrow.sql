CREATE TABLE "proposal_trades" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "proposal_trades_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"proposal_id" bigint NOT NULL,
	"account_id" text NOT NULL,
	"security_id" text,
	"ticker_symbol" text NOT NULL,
	"name" text,
	"security_type" text NOT NULL,
	"action" text NOT NULL,
	"quantity" numeric(24, 8) NOT NULL,
	"order_type" text NOT NULL,
	"limit_price" numeric(19, 4),
	"quote_price" numeric(19, 6),
	"quote_source" text,
	"quote_taken_at" timestamp with time zone,
	"quote_as_of" date,
	"estimated_value" numeric(19, 4),
	"reason" text NOT NULL,
	"problem" text
);
--> statement-breakpoint
CREATE TABLE "proposals" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "proposals_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"plaid_env" text NOT NULL,
	"scope" text NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'proposed' NOT NULL,
	"summary" text NOT NULL,
	"ips_citations" jsonb NOT NULL,
	"checks" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"decided_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "proposal_trades" ADD CONSTRAINT "proposal_trades_proposal_id_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."proposals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposal_trades" ADD CONSTRAINT "proposal_trades_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposal_trades" ADD CONSTRAINT "proposal_trades_security_id_securities_id_fk" FOREIGN KEY ("security_id") REFERENCES "public"."securities"("id") ON DELETE no action ON UPDATE no action;