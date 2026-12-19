-- The daily design bot's drafts (one per category per day), hidden until the owner approves them.
CREATE TABLE IF NOT EXISTS `design_drafts` (
	`id` text PRIMARY KEY NOT NULL,
	`day` text NOT NULL,
	`category` text NOT NULL,
	`phrase_id` text NOT NULL,
	`layout` text NOT NULL,
	`garment` text NOT NULL,
	`serial` integer NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`product_id` text,
	`printful_product_id` text,
	`mockup_task` text,
	`files` text DEFAULT '{}' NOT NULL,
	`error` text,
	`decided_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `design_drafts_phrase_id_unique` ON `design_drafts` (`phrase_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `design_drafts_day` ON `design_drafts` (`day`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `design_drafts_status` ON `design_drafts` (`status`);
