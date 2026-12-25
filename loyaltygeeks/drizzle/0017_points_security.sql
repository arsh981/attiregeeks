-- Safe to run twice (a PR preview may apply it first).
ALTER TYPE "staff_action" ADD VALUE IF NOT EXISTS 'adjust';--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "require_sale_proof" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "approval_over_cents" integer DEFAULT 10000;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "max_sales_per_day" integer DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_actions" ADD COLUMN IF NOT EXISTS "receipt_no" text;--> statement-breakpoint
ALTER TABLE "staff_actions" ADD COLUMN IF NOT EXISTS "status" text DEFAULT 'done' NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_actions" ADD COLUMN IF NOT EXISTS "hold_reason" text;--> statement-breakpoint
ALTER TABLE "staff_actions" ADD COLUMN IF NOT EXISTS "decided_by" uuid REFERENCES "users"("id") ON DELETE set null;--> statement-breakpoint
ALTER TABLE "staff_actions" ADD COLUMN IF NOT EXISTS "decided_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staff_actions_org_receipt" ON "staff_actions" ("org_id","receipt_no");--> statement-breakpoint
-- The app store review business follows written steps that have no receipt.
UPDATE "organizations" SET "require_sale_proof" = false WHERE "slug" = 'demo-cafe';
