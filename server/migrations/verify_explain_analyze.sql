-- Read-only EXPLAIN ANALYZE checks for the highest-frequency queries (PostgreSQL)
-- Run against your Render PostgreSQL database before and after applying 001_add_query_indexes.sql.

EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM menu_items WHERE available = TRUE ORDER BY sort_order ASC, id ASC;

EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM orders WHERE table_number = 4 AND status IN ('New', 'Preparing', 'Ready', 'Served') ORDER BY id DESC;

EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM orders WHERE table_number = 4 AND status IN ('New', 'Preparing', 'Ready', 'Served') ORDER BY id ASC;

EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM orders ORDER BY id DESC LIMIT 200;

EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM bills ORDER BY id DESC LIMIT 200;

EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM table_calls ORDER BY id DESC LIMIT 100;

EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM customers WHERE phone = '+91 98201 44100' LIMIT 1;

EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM customers WHERE LOWER(name) = LOWER('Walk-in Guest') LIMIT 1;
