-- New visitor offer: one discount code per email address, and what it took off each order.
CREATE TABLE discount_codes (
	code text PRIMARY KEY NOT NULL,
	email text NOT NULL,
	percent integer NOT NULL,
	emailed_at integer,
	created_at integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX discount_codes_email ON discount_codes (email);
--> statement-breakpoint
CREATE INDEX discount_codes_emailed ON discount_codes (emailed_at);
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN discount_code text;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN discount_percent integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN discount_cents integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE INDEX orders_discount_code ON orders (discount_code);
