CREATE TABLE `email_opt_outs` (
	`email` text PRIMARY KEY NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `product_views` (
	`customer_id` text NOT NULL,
	`product_id` text NOT NULL,
	`viewed_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `product_views_pk` ON `product_views` (`customer_id`,`product_id`);--> statement-breakpoint
CREATE INDEX `product_views_viewed` ON `product_views` (`viewed_at`);--> statement-breakpoint
ALTER TABLE `customers` ADD `marketing_opt_in` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `customers` ADD `cart` text;--> statement-breakpoint
ALTER TABLE `customers` ADD `cart_updated_at` integer;--> statement-breakpoint
ALTER TABLE `customers` ADD `cart_reminded_at` integer;--> statement-breakpoint
ALTER TABLE `customers` ADD `browse_reminded_at` integer;--> statement-breakpoint
ALTER TABLE `orders` ADD `reminder_sent_at` integer;