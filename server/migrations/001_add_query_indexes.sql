-- Migration 001: Targeted indexes for high-frequency read/billing queries
-- Only columns used in hot WHERE / ORDER BY clauses are indexed to avoid write slowdowns.

-- 1. Public QR Menu hot read:
--    SELECT * FROM menu_items WHERE available = 1 ORDER BY sort_order ASC, id ASC
CREATE INDEX idx_menu_items_available_sort
  ON menu_items (available, sort_order, id);

-- 2. Customer active table orders + Cashier checkout active order lookup:
--    SELECT * FROM orders WHERE table_number = ? AND status IN ('New', 'Preparing', 'Ready', 'Served') ORDER BY id DESC / ASC
CREATE INDEX idx_orders_table_status_id
  ON orders (table_number, status, id);

-- 3. Active call resolution on table checkout:
--    UPDATE table_calls SET status = 'Resolved' ... WHERE table_number = ? AND status IN ('Open', 'Acknowledged')
CREATE INDEX idx_table_calls_table_status
  ON table_calls (table_number, status);

-- 4. Customer loyalty lookup during bill checkout:
--    SELECT * FROM customers WHERE phone = ? LIMIT 1
CREATE INDEX idx_customers_phone
  ON customers (phone);

-- 5. Fallback customer lookup by name during bill checkout (uses case-insensitive table collation):
--    SELECT * FROM customers WHERE name = ? LIMIT 1
CREATE INDEX idx_customers_name
  ON customers (name);
