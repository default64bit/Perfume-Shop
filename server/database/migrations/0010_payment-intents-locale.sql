ALTER TABLE "payment_intents" ADD COLUMN "locale" "locale" DEFAULT 'fa' NOT NULL;--> statement-breakpoint
ALTER TABLE "payment_intents" ALTER COLUMN "locale" DROP DEFAULT;
