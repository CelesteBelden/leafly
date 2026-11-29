CREATE TABLE "recurring_decisions" (
	"plaid_env" text NOT NULL,
	"merchant_key" text NOT NULL,
	"status" text NOT NULL,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recurring_decisions_plaid_env_merchant_key_pk" PRIMARY KEY("plaid_env","merchant_key")
);
