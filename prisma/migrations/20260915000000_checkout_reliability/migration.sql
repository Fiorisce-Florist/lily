-- Consolidate legacy carts before enforcing one cart per user.
WITH ranked_carts AS (
  SELECT id, user_id, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY created_at DESC, id DESC) AS rank
  FROM carts
), primary_carts AS (
  SELECT user_id, id FROM ranked_carts WHERE rank = 1
)
UPDATE cart_items AS item
SET cart_id = primary_cart.id
FROM ranked_carts AS old_cart
JOIN primary_carts AS primary_cart ON primary_cart.user_id = old_cart.user_id
WHERE item.cart_id = old_cart.id AND old_cart.rank > 1;

DELETE FROM carts
WHERE id IN (
  SELECT id FROM (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY created_at DESC, id DESC) AS rank
    FROM carts
  ) AS ranked_carts
  WHERE rank > 1
);

-- Merge duplicate cart lines, preserving the newest row and capping quantity at ten.
WITH duplicate_lines AS (
  SELECT
    id,
    FIRST_VALUE(id) OVER (
      PARTITION BY cart_id, product_id, COALESCE(variant_id, '')
      ORDER BY updated_at DESC, id DESC
    ) AS keeper_id,
    SUM(quantity) OVER (
      PARTITION BY cart_id, product_id, COALESCE(variant_id, '')
    ) AS merged_quantity,
    ROW_NUMBER() OVER (
      PARTITION BY cart_id, product_id, COALESCE(variant_id, '')
      ORDER BY updated_at DESC, id DESC
    ) AS rank
  FROM cart_items
)
UPDATE cart_items AS item
SET quantity = LEAST(10, duplicate_lines.merged_quantity)
FROM duplicate_lines
WHERE item.id = duplicate_lines.keeper_id AND duplicate_lines.rank = 1;

WITH duplicate_lines AS (
  SELECT id, ROW_NUMBER() OVER (
    PARTITION BY cart_id, product_id, COALESCE(variant_id, '')
    ORDER BY updated_at DESC, id DESC
  ) AS rank
  FROM cart_items
)
DELETE FROM cart_items
WHERE id IN (SELECT id FROM duplicate_lines WHERE rank > 1);

ALTER TABLE carts ADD CONSTRAINT carts_user_id_key UNIQUE (user_id);
CREATE UNIQUE INDEX cart_items_cart_product_variant_key
  ON cart_items(cart_id, product_id, variant_id);
CREATE UNIQUE INDEX cart_items_cart_product_standard_key
  ON cart_items(cart_id, product_id)
  WHERE variant_id IS NULL;

ALTER TABLE orders ADD COLUMN checkout_attempt_id VARCHAR(36);
CREATE UNIQUE INDEX orders_checkout_attempt_id_key ON orders(checkout_attempt_id);

ALTER TABLE payment_logs ADD COLUMN provider_request_id VARCHAR(255);
CREATE UNIQUE INDEX payment_logs_provider_request_id_key ON payment_logs(provider_request_id);
