DROP INDEX "courier_connections_org_courier";--> statement-breakpoint
ALTER TABLE "courier_connections" ADD COLUMN "location_id" uuid;--> statement-breakpoint
-- An account connected for the whole business goes to one location: the first one delivering, else the oldest.
UPDATE "courier_connections" c SET "location_id" = (SELECT l."id" FROM "locations" l WHERE l."org_id" = c."org_id" ORDER BY coalesce((l."delivery"->>'enabled')::boolean, false) DESC, l."created_at", l."id" LIMIT 1);--> statement-breakpoint
-- Only a business with no locations is left, and it can't deliver.
DELETE FROM "courier_connections" WHERE "location_id" IS NULL;--> statement-breakpoint
ALTER TABLE "courier_connections" ALTER COLUMN "location_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "courier_connections" ADD CONSTRAINT "courier_connections_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "courier_connections_location_courier" ON "courier_connections" USING btree ("location_id","courier");
