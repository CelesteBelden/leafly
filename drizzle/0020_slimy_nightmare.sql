CREATE TABLE "budgets" (
	"plaid_env" text NOT NULL,
	"category" text NOT NULL,
	"monthly" numeric(19, 2) NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "budgets_plaid_env_category_pk" PRIMARY KEY("plaid_env","category")
);
