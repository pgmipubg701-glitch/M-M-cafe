-- Read-only EXPLAIN ANALYZE checks for the highest-frequency queries (MySQL 8.0+)
-- Run against your MySQL instance before and after applying 001_add_query_indexes.sql.

EXPLAIN ANALYZE
SELECT * FROM menu_items WHERE available = 1 ORDER BY sort_order ASC, id ASC;

EXPLAIN ANALYZE
SELECT * FROM orders WHERE table_number = 4 AND status IN ('New', 'Preparing', 'Ready', 'Served') ORDER BY id DESC;

EXPLAIN ANALYZE
SELECT * FROM orders WHERE table_number = 4 AND status IN ('New', 'Preparing', 'Ready', 'Served') ORDER BY id ASC;

EXPLAIN ANALYZE
SELECT * FROM orders ORDER BY id DESC LIMIT 200;

EXPLAIN ANALYZE
SELECT * FROM bills ORDER BY id DESC LIMIT 200;

EXPLAIN ANALYZE
SELECT * FROM table_calls ORDER BY id DESC LIMIT 100;

EXPLAIN ANALYZE
SELECT * FROM customers WHERE phone = '+91 98201 44100' LIMIT 1;

EXPLAIN ANALYZE
SELECT * FROM customers WHERE name = 'Walk-in Guest' LIMIT 1;
