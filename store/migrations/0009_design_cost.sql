-- Printful's cost for one design (cheapest size, shipped to Canada), shown on /admin/designs.
ALTER TABLE design_drafts ADD COLUMN cost text;
