-- Links made before a business or location was renamed still had the old name in them.
-- Rebuild them from today's names. The old links go to the old-link tables, so they and
-- printed QR codes keep working. Runs after the code that reads those tables is live.
DO $$
DECLARE
  r record;
  base text;
  next text;
  n int;
BEGIN
  PERFORM pg_advisory_xact_lock(81726355);
  -- Same rule as linkText() in src/lib/loyalty.ts.
  CREATE FUNCTION pg_temp.link_text(s text) RETURNS text LANGUAGE sql AS
    $f$ SELECT coalesce(nullif(regexp_replace(left(trim(both '-' from regexp_replace(lower(s), '[^a-z0-9]+', '-', 'g')), 48), '-$', ''), ''), 'store') $f$;

  -- This store has the same name for the business and its one location, so split it by hand.
  CREATE TEMP TABLE chosen ON COMMIT DROP AS
    SELECT id AS org_id FROM organizations WHERE slug = 'kuldip-singh-loyaltygeeks-admin';

  FOR r IN SELECT id, name, slug, id IN (SELECT org_id FROM chosen) AS split FROM organizations WHERE deleted_at IS NULL ORDER BY created_at LOOP
    base := CASE WHEN r.split THEN 'great-choice-meats' ELSE pg_temp.link_text(r.name) END;
    CONTINUE WHEN r.slug = base OR r.slug ~ ('^' || base || '-[0-9]+$') OR EXISTS (SELECT 1 FROM org_old_links WHERE org_id = r.id);
    next := base;
    n := 2;
    WHILE EXISTS (SELECT 1 FROM organizations WHERE slug = next) OR EXISTS (SELECT 1 FROM org_old_links WHERE slug = next) LOOP
      next := base || '-' || n;
      n := n + 1;
    END LOOP;
    INSERT INTO org_old_links (slug, org_id) VALUES (r.slug, r.id);
    UPDATE organizations SET slug = next WHERE id = r.id;
  END LOOP;

  FOR r IN SELECT l.id, l.org_id, l.name, l.slug, pg_temp.link_text(o.name) AS brand, l.slug = 'main' AND l.org_id IN (SELECT org_id FROM chosen) AS split
           FROM locations l JOIN organizations o ON o.id = l.org_id WHERE o.deleted_at IS NULL ORDER BY l.created_at LOOP
    base := pg_temp.link_text(r.name);
    IF left(base, length(r.brand) + 1) = r.brand || '-' THEN base := substr(base, length(r.brand) + 2); END IF;
    IF r.split THEN base := 'burnaby'; END IF;
    CONTINUE WHEN r.slug = base OR r.slug ~ ('^' || base || '-[0-9]+$') OR EXISTS (SELECT 1 FROM location_old_links WHERE location_id = r.id);
    next := base;
    n := 2;
    WHILE next IN ('join', 'order') OR EXISTS (SELECT 1 FROM locations WHERE org_id = r.org_id AND slug = next)
      OR EXISTS (SELECT 1 FROM location_old_links WHERE org_id = r.org_id AND slug = next) LOOP
      next := base || '-' || n;
      n := n + 1;
    END LOOP;
    INSERT INTO location_old_links (org_id, slug, location_id) VALUES (r.org_id, r.slug, r.id);
    UPDATE locations SET slug = next WHERE id = r.id;
  END LOOP;
END $$;
