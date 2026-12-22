-- Safe to run twice (a PR preview may apply it first).
ALTER TABLE "points_transactions" ADD COLUMN IF NOT EXISTS "value_cents" double precision;
