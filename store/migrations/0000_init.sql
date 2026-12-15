CREATE TABLE `fulfillments` (
	`id` text PRIMARY KEY NOT NULL,
	`order_number` integer NOT NULL,
	`kind` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`printful_order_id` text,
	`printful_status` text,
	`error` text,
	`carrier` text,
	`tracking_number` text,
	`tracking_url` text,
	`shipped_at` integer,
	`customer_notified_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`order_number`) REFERENCES `orders`(`number`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `fulfillments_order_kind` ON `fulfillments` (`order_number`,`kind`);--> statement-breakpoint
CREATE INDEX `fulfillments_status` ON `fulfillments` (`kind`,`status`);--> statement-breakpoint
CREATE TABLE `order_items` (
	`id` text PRIMARY KEY NOT NULL,
	`order_number` integer NOT NULL,
	`variant_id` text,
	`fulfillment` text NOT NULL,
	`product_title` text NOT NULL,
	`variant_title` text NOT NULL,
	`image_url` text,
	`quantity` integer NOT NULL,
	`unit_price_cents` integer NOT NULL,
	FOREIGN KEY (`order_number`) REFERENCES `orders`(`number`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`variant_id`) REFERENCES `variants`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `order_items_order` ON `order_items` (`order_number`);--> statement-breakpoint
CREATE TABLE `orders` (
	`number` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`token` text NOT NULL,
	`brand` text DEFAULT 'attire' NOT NULL,
	`email` text,
	`shipping_address` text,
	`shipping_country` text NOT NULL,
	`shipping_state` text,
	`currency` text NOT NULL,
	`subtotal_cents` integer NOT NULL,
	`shipping_cents` integer DEFAULT 0 NOT NULL,
	`manual_shipping_cents` integer DEFAULT 0 NOT NULL,
	`total_cents` integer NOT NULL,
	`paid_amount` integer,
	`paid_currency` text,
	`shipping_method` text,
	`payment_status` text DEFAULT 'pending' NOT NULL,
	`stripe_session_id` text,
	`stripe_payment_intent_id` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`paid_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `orders_token_unique` ON `orders` (`token`);--> statement-breakpoint
CREATE INDEX `orders_created` ON `orders` (`created_at`);--> statement-breakpoint
CREATE INDEX `orders_payment_intent` ON `orders` (`stripe_payment_intent_id`);--> statement-breakpoint
CREATE TABLE `pages` (
	`slug` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`in_footer` integer DEFAULT true NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `products` (
	`id` text PRIMARY KEY NOT NULL,
	`handle` text NOT NULL,
	`title` text NOT NULL,
	`description_html` text DEFAULT '' NOT NULL,
	`brand` text DEFAULT 'attire' NOT NULL,
	`fulfillment` text DEFAULT 'printful' NOT NULL,
	`product_type` text DEFAULT '' NOT NULL,
	`tags` text DEFAULT '[]' NOT NULL,
	`images` text DEFAULT '[]' NOT NULL,
	`option_names` text DEFAULT '[]' NOT NULL,
	`visible` integer DEFAULT true NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`shopify_id` text,
	`printful_sync_product_id` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `products_handle_unique` ON `products` (`handle`);--> statement-breakpoint
CREATE UNIQUE INDEX `products_shopify_id_unique` ON `products` (`shopify_id`);--> statement-breakpoint
CREATE INDEX `products_brand` ON `products` (`brand`,`visible`);--> statement-breakpoint
CREATE TABLE `reviews` (
	`id` text PRIMARY KEY NOT NULL,
	`product_handle` text NOT NULL,
	`rating` integer NOT NULL,
	`title` text,
	`body` text DEFAULT '' NOT NULL,
	`reviewer_name` text DEFAULT 'Customer' NOT NULL,
	`reviewed_at` integer,
	`source` text DEFAULT 'judgeme' NOT NULL,
	`source_key` text NOT NULL,
	`published` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reviews_source_key_unique` ON `reviews` (`source_key`);--> statement-breakpoint
CREATE INDEX `reviews_handle` ON `reviews` (`product_handle`);--> statement-breakpoint
CREATE TABLE `variants` (
	`id` text PRIMARY KEY NOT NULL,
	`product_id` text NOT NULL,
	`title` text NOT NULL,
	`options` text DEFAULT '[]' NOT NULL,
	`price_cents` integer NOT NULL,
	`compare_at_cents` integer,
	`sku` text,
	`image_url` text,
	`available` integer DEFAULT true NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`shopify_variant_id` text,
	`printful_variant_id` integer,
	`printful_sync_variant_id` text,
	`printful_files` text DEFAULT '[]' NOT NULL,
	`printful_options` text DEFAULT '[]' NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `variants_shopify_variant_id_unique` ON `variants` (`shopify_variant_id`);--> statement-breakpoint
CREATE INDEX `variants_product` ON `variants` (`product_id`);--> statement-breakpoint
-- Order numbers start at #1001
INSERT INTO `sqlite_sequence` (`name`, `seq`) VALUES ('orders', 1000);
