-- Safe to run twice (a PR preview may apply it first).
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "free_via_clover" boolean DEFAULT false NOT NULL;
