ALTER TABLE "locations" ADD COLUMN "stripe_account_id" text;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "stripe_card_payments_active" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "stripe_account_id" text;--> statement-breakpoint
-- An account connected for a whole business goes to its oldest location.
UPDATE "locations" l SET "stripe_account_id" = o."stripe_account_id", "stripe_card_payments_active" = o."stripe_card_payments_active" FROM "organizations" o WHERE o."id" = l."org_id" AND o."stripe_account_id" IS NOT NULL AND l."id" = (SELECT f."id" FROM "locations" f WHERE f."org_id" = o."id" ORDER BY f."created_at", f."id" LIMIT 1);
