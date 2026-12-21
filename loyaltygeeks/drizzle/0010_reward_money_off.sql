-- Safe to run twice (a PR preview may apply it first).
ALTER TABLE "rewards" ADD COLUMN IF NOT EXISTS "value_cents" integer;