CREATE TABLE "apple_wallet_registrations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"device_library_id" text NOT NULL,
	"push_token" text NOT NULL,
	"customer_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "wallet_updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "google_wallet_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "apple_wallet_registrations" ADD CONSTRAINT "apple_wallet_registrations_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "apple_wallet_device_customer" ON "apple_wallet_registrations" USING btree ("device_library_id","customer_id");--> statement-breakpoint
CREATE INDEX "apple_wallet_customer" ON "apple_wallet_registrations" USING btree ("customer_id");