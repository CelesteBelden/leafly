CREATE TABLE "holdings" (
	"account_id" text NOT NULL,
	"security_id" text NOT NULL,
	"connection_id" uuid NOT NULL,
	"quantity" numeric(24, 8),
	"institution_price" numeric(19, 6),
	"institution_price_as_of" date,
	"institution_value" numeric(19, 4),
	"cost_basis" numeric(19, 4),
	"iso_currency_code" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone,
	CONSTRAINT "holdings_account_id_security_id_pk" PRIMARY KEY("account_id","security_id")
);
--> statement-breakpoint
CREATE TABLE "investment_transactions" (
	"id" text PRIMARY KEY NOT NULL,
	"connection_id" uuid NOT NULL,
	"account_id" text NOT NULL,
	"security_id" text,
	"date" date NOT NULL,
	"name" text,
	"quantity" numeric(24, 8),
	"amount" numeric(19, 4),
	"price" numeric(19, 6),
	"fees" numeric(19, 4),
	"type" text,
	"subtype" text,
	"cancel_transaction_id" text,
	"iso_currency_code" text,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "securities" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text,
	"ticker_symbol" text,
	"type" text,
	"subtype" text,
	"is_cash_equivalent" boolean,
	"close_price" numeric(19, 6),
	"close_price_as_of" date,
	"iso_currency_code" text,
	"sector" text,
	"industry" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "connections" ADD COLUMN "investments_synced_through" date;--> statement-breakpoint
ALTER TABLE "holdings" ADD CONSTRAINT "holdings_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holdings" ADD CONSTRAINT "holdings_security_id_securities_id_fk" FOREIGN KEY ("security_id") REFERENCES "public"."securities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holdings" ADD CONSTRAINT "holdings_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investment_transactions" ADD CONSTRAINT "investment_transactions_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investment_transactions" ADD CONSTRAINT "investment_transactions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investment_transactions" ADD CONSTRAINT "investment_transactions_security_id_securities_id_fk" FOREIGN KEY ("security_id") REFERENCES "public"."securities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "holdings_connection_idx" ON "holdings" USING btree ("connection_id");--> statement-breakpoint
CREATE INDEX "investment_transactions_account_date_idx" ON "investment_transactions" USING btree ("account_id","date");