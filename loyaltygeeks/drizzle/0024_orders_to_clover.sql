CREATE TABLE "clover_sent_orders" (
	"order_id" uuid PRIMARY KEY NOT NULL,
	"merchant_id" text NOT NULL,
	"clover_order_id" text,
	"status" text DEFAULT 'sending' NOT NULL,
	"printed" boolean DEFAULT false NOT NULL,
	"error" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "orders_to_clover" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "clover_sent_orders" ADD CONSTRAINT "clover_sent_orders_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "clover_sent_orders_clover" ON "clover_sent_orders" USING btree ("merchant_id","clover_order_id");