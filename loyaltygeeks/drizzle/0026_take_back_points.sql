-- Safe to run twice (an early preview of points security already added these to the live database).
ALTER TABLE "staff_actions" ADD COLUMN IF NOT EXISTS "status" text DEFAULT 'done' NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_actions" ADD COLUMN IF NOT EXISTS "decided_by" uuid REFERENCES "users"("id") ON DELETE set null;--> statement-breakpoint
ALTER TABLE "staff_actions" ADD COLUMN IF NOT EXISTS "decided_at" timestamp with time zone;
