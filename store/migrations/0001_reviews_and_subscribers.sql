CREATE TABLE `subscribers` (
	`email` text PRIMARY KEY NOT NULL,
	`brand` text DEFAULT 'attire' NOT NULL,
	`source` text DEFAULT 'footer' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`resend_synced_at` integer
);
--> statement-breakpoint
CREATE INDEX `subscribers_created` ON `subscribers` (`created_at`);--> statement-breakpoint
ALTER TABLE `reviews` ADD `order_number` integer;--> statement-breakpoint
ALTER TABLE `reviews` ADD `email` text;--> statement-breakpoint
ALTER TABLE `reviews` ADD `verified` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX `reviews_pending` ON `reviews` (`published`,`created_at`);