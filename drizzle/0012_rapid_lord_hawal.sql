CREATE TABLE "concept_cards_seen" (
	"term" text PRIMARY KEY NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
