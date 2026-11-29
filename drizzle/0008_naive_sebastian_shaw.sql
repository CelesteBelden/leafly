CREATE TABLE "net_worth_snapshots" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "net_worth_snapshots_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"plaid_env" text NOT NULL,
	"date" date NOT NULL,
	"cash" numeric(19, 4) NOT NULL,
	"investments" numeric(19, 4) NOT NULL,
	"other_assets" numeric(19, 4) NOT NULL,
	"credit_cards" numeric(19, 4) NOT NULL,
	"loans" numeric(19, 4) NOT NULL,
	"net_worth" numeric(19, 4) NOT NULL,
	"taken_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "net_worth_snapshots_env_date_idx" ON "net_worth_snapshots" USING btree ("plaid_env","date","taken_at");