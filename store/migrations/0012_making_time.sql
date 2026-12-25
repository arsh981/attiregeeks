-- Printful makes most orders in 2–5 business days, so the shipping policy and FAQ say that too (they said 1–3).
-- Data-only. The product page's numbers are in src/lib/delivery.ts.
UPDATE pages SET body = REPLACE(body, '1–3 business days', '2–5 business days'), updated_at = unixepoch() * 1000 WHERE slug IN ('shipping-policy', 'faq') AND instr(body, '1–3 business days') > 0;
