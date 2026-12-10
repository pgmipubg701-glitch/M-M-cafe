-- Migration 001: Targeted PostgreSQL indexes for high-frequency read & billing queries
-- Only columns used in hot WHERE / ORDER BY clauses are indexed to avoid write slowdowns.

-- 1. Public QR Menu hot read:
--    SELECT * FROM menu_items WHERE available = TRUE ORDER BY sort_order ASC, id ASC
CREATE INDEX IF NOT EXISTS idx_menu_items_available_sort
  ON menu_items (available, sort_order, id);

-- 2. Customer active table orders + Cashier checkout active order lookup:
--    SELECT * FROM orders WHERE table_number = $1 AND status IN ('New', 'Preparing', 'Ready', 'Served') ORDER BY id DESC / ASC
CREATE INDEX IF NOT EXISTS idx_orders_table_status_id
  ON orders (table_number, status, id);

-- 3. Active call resolution on table checkout:
--    UPDATE table_calls SET status = 'Resolved' ... WHERE table_number = $1 AND status IN ('Open', 'Acknowledged')
CREATE INDEX IF NOT EXISTS idx_table_calls_table_status
  ON table_calls (table_number, status);

-- 4. Customer loyalty lookup by phone during bill checkout:
--    SELECT * FROM customers WHERE phone = $1 LIMIT 1
CREATE INDEX IF NOT EXISTS idx_customers_phone
  ON customers (phone);

-- 5. Fallback case-insensitive customer lookup by name during bill checkout:
--    SELECT * FROM customers WHERE LOWER(name) = LOWER($1) LIMIT 1
CREATE INDEX IF NOT EXISTS idx_customers_lower_name
  ON customers (LOWER(name));
