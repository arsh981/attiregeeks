-- Safe to run twice (a PR preview may apply it first).
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "deleted_by" text;
