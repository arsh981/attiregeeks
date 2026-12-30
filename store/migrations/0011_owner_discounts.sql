-- The owner's own discount codes (/admin/discounts) have no email, and can have a minimum spend, a use limit and an end.
-- SQLite can't make a column optional, so the table is rebuilt with its rows.
CREATE TABLE discount_codes_new (
	code text PRIMARY KEY NOT NULL,
	email text,
	percent integer NOT NULL,
	active integer DEFAULT true NOT NULL,
	min_cents integer DEFAULT 0 NOT NULL,
	max_uses integer,
	ends_at integer,
	emailed_at integer,
	created_at integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
INSERT INTO discount_codes_new (code, email, percent, emailed_at, created_at) SELECT code, email, percent, emailed_at, created_at FROM discount_codes;
--> statement-breakpoint
DROP TABLE discount_codes;
--> statement-breakpoint
ALTER TABLE discount_codes_new RENAME TO discount_codes;
--> statement-breakpoint
CREATE UNIQUE INDEX discount_codes_email ON discount_codes (email);
--> statement-breakpoint
CREATE INDEX discount_codes_emailed ON discount_codes (emailed_at);
