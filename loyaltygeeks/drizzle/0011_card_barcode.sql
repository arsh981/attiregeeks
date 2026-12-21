-- Safe to run twice (a PR preview may apply it first).
ALTER TABLE "card_designs" ADD COLUMN IF NOT EXISTS "barcode" text DEFAULT 'qr' NOT NULL;
