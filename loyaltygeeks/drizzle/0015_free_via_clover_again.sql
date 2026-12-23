-- 0014 reached the shared database before 0013_free_via_clover, and drizzle skips anything older
-- than the last one applied, so that column could be missing there. Does nothing where it exists.
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "free_via_clover" boolean DEFAULT false NOT NULL;
