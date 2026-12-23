-- 0013_free_via_clover is dated before 0014_deleted_businesses. A database that ran 0014 first
-- (a PR preview did) skips 0013 without an error, so add its column here too. Safe to run twice.
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "free_via_clover" boolean DEFAULT false NOT NULL;
