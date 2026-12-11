-- Product photos were copied off Shopify into public/media/products (same file names),
-- so they keep working after Shopify is cancelled. Data-only: points stored image addresses there.
-- A leftover ?v=123 after the file name is harmless.
UPDATE products SET images = REPLACE(images, 'https://cdn.shopify.com/s/files/1/0826/6488/2494/files/', '/media/products/') WHERE instr(images, 'https://cdn.shopify.com/s/files/1/0826/6488/2494/files/') > 0;
UPDATE products SET images = REPLACE(images, 'https://attiregeeks.com/cdn/shop/files/', '/media/products/') WHERE instr(images, 'https://attiregeeks.com/cdn/shop/files/') > 0;
UPDATE variants SET image_url = REPLACE(image_url, 'https://cdn.shopify.com/s/files/1/0826/6488/2494/files/', '/media/products/') WHERE instr(image_url, 'https://cdn.shopify.com/s/files/1/0826/6488/2494/files/') > 0;
UPDATE variants SET image_url = REPLACE(image_url, 'https://attiregeeks.com/cdn/shop/files/', '/media/products/') WHERE instr(image_url, 'https://attiregeeks.com/cdn/shop/files/') > 0;
UPDATE order_items SET image_url = REPLACE(image_url, 'https://cdn.shopify.com/s/files/1/0826/6488/2494/files/', '/media/products/') WHERE instr(image_url, 'https://cdn.shopify.com/s/files/1/0826/6488/2494/files/') > 0;
UPDATE order_items SET image_url = REPLACE(image_url, 'https://attiregeeks.com/cdn/shop/files/', '/media/products/') WHERE instr(image_url, 'https://attiregeeks.com/cdn/shop/files/') > 0;
UPDATE customers SET cart = REPLACE(cart, 'https://cdn.shopify.com/s/files/1/0826/6488/2494/files/', '/media/products/') WHERE instr(cart, 'https://cdn.shopify.com/s/files/1/0826/6488/2494/files/') > 0;
UPDATE customers SET cart = REPLACE(cart, 'https://attiregeeks.com/cdn/shop/files/', '/media/products/') WHERE instr(cart, 'https://attiregeeks.com/cdn/shop/files/') > 0;
