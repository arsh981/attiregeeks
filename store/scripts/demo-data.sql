-- Demo products for trying the store locally (`npm run db:seed`). Not used in production.
INSERT OR IGNORE INTO products (id, handle, title, description_html, brand, fulfillment, product_type, tags, images, option_names, sort_order)
VALUES
 ('demo-p1', 'believe-hoodie', 'Believe Hoodie', '<p>Heavyweight hoodie with a soft brushed inside.</p><ul><li>80% cotton</li><li>Printed on demand</li></ul>', 'attire', 'printful', 'Hoodies', '["Motivational"]', '[]', '["Color","Size"]', 1),
 ('demo-p2', 'faith-tee', 'Faith Over Fear Tee', '<p>Classic fit tee.</p>', 'attire', 'printful', 'T-Shirts', '["Love"]', '[]', '["Size"]', 2),
 ('demo-p3', 'shilajit', 'Pure Himalayan Shilajit', '<p>Lab tested resin, packed by our team.</p>', 'wellness', 'manual', 'Wellness', '["Shilajit"]', '[]', '["Size"]', 3);
INSERT OR IGNORE INTO variants (id, product_id, title, options, price_cents, position, printful_variant_id, printful_files)
VALUES
 ('demo-v1', 'demo-p1', 'Black / M', '["Black","M"]', 6550, 1, 4012, '[{"type":"default","url":"https://example.com/print.png"}]'),
 ('demo-v2', 'demo-p1', 'Black / L', '["Black","L"]', 6550, 2, 4013, '[{"type":"default","url":"https://example.com/print.png"}]'),
 ('demo-v3', 'demo-p1', 'White / M', '["White","M"]', 6550, 3, 4014, '[{"type":"default","url":"https://example.com/print.png"}]'),
 ('demo-v4', 'demo-p2', 'M', '["M"]', 3499, 1, 4015, '[{"type":"default","url":"https://example.com/print.png"}]'),
 ('demo-v5', 'demo-p3', '30g', '["30g"]', 4500, 1, NULL, '[]'),
 ('demo-v6', 'demo-p3', '50g', '["50g"]', 6500, 2, NULL, '[]');
INSERT OR IGNORE INTO pages (slug, title, body) VALUES ('shipping-policy', 'Shipping policy', 'Demo text. Paste the real policy in /admin/pages.');
