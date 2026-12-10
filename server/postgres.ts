import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import type { Pool as PgPool, QueryResultRow } from 'pg';
import type {
  BillRecord,
  CallStatus,
  CallType,
  CustomerRecord,
  DishBadge,
  EventInquiry,
  EventInquiryStatus,
  ExpenseRecord,
  InventoryItem,
  KitchenOrder,
  MenuCategory,
  MenuItem,
  OrderItem,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  ReservationRecord,
  ReservationStatus,
  RestaurantTable,
  StaffMember,
  StaffRole,
  TableCall,
  TableStatus,
} from '../src/types.ts';
import {
  APPROVED_MENU_VERSION,
  SEED_CUSTOMERS,
  SEED_EXPENSES,
  SEED_INVENTORY,
  SEED_MENU_ITEMS,
  SEED_RESERVATIONS,
  SEED_STAFF_ROSTER,
  SEED_TABLES,
  STAFF_PASSCODES_VERSION,
} from './seed.ts';
import { hashPasscode } from './auth.ts';
import type { DatabaseEngine, StaffWithHash } from './db.ts';

const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const POSTGRES_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS menu_items (
    id SERIAL PRIMARY KEY,
    name VARCHAR(160) NOT NULL,
    category VARCHAR(20) NOT NULL CHECK (category IN ('Food', 'Drinks', 'Desserts')),
    subcategory VARCHAR(80) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    price_inr NUMERIC(10,2) NOT NULL,
    badge VARCHAR(30) NULL,
    is_jain_available BOOLEAN NOT NULL DEFAULT FALSE,
    is_vegan BOOLEAN NOT NULL DEFAULT FALSE,
    prep_mins INT NOT NULL DEFAULT 12,
    image_url VARCHAR(500) NULL,
    available BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS restaurant_tables (
    table_number INT PRIMARY KEY,
    label VARCHAR(40) NOT NULL,
    seats INT NOT NULL DEFAULT 4,
    status VARCHAR(20) NOT NULL DEFAULT 'Available' CHECK (status IN ('Available', 'Occupied', 'Billing', 'Reserved')),
    guest_count INT NOT NULL DEFAULT 0,
    waiter_name VARCHAR(120) NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS orders (
    id SERIAL PRIMARY KEY,
    table_number INT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'New' CHECK (status IN ('New', 'Preparing', 'Ready', 'Served', 'Paid', 'Cancelled')),
    subtotal NUMERIC(10,2) NOT NULL,
    gst_amount NUMERIC(10,2) NOT NULL,
    total_amount NUMERIC(10,2) NOT NULL,
    waiter_name VARCHAR(120) NULL,
    notes TEXT NOT NULL DEFAULT '',
    items_json JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS table_calls (
    id SERIAL PRIMARY KEY,
    table_number INT NOT NULL,
    call_type VARCHAR(20) NOT NULL CHECK (call_type IN ('Waiter', 'Bill')),
    status VARCHAR(20) NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Acknowledged', 'Resolved')),
    assigned_waiter VARCHAR(120) NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ NULL
  )`,
  `CREATE TABLE IF NOT EXISTS bills (
    id SERIAL PRIMARY KEY,
    invoice_number VARCHAR(60) NOT NULL UNIQUE,
    table_number INT NOT NULL,
    order_ids_json JSONB NOT NULL,
    subtotal NUMERIC(10,2) NOT NULL,
    discount_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
    parcel_charge NUMERIC(10,2) NOT NULL DEFAULT 0,
    gst_amount NUMERIC(10,2) NOT NULL,
    total_amount NUMERIC(10,2) NOT NULL,
    payment_status VARCHAR(20) NOT NULL DEFAULT 'Paid' CHECK (payment_status IN ('Paid', 'Pending', 'Payment Failed')),
    payment_method VARCHAR(20) NOT NULL DEFAULT 'Cash' CHECK (payment_method IN ('Cash', 'UPI', 'Card', 'Credit', 'Pending', 'Payment Failed')),
    customer_name VARCHAR(160) NOT NULL DEFAULT 'Walk-in Guest',
    customer_phone VARCHAR(40) NOT NULL DEFAULT '',
    cashier_name VARCHAR(120) NOT NULL,
    items_json JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS expenses (
    id SERIAL PRIMARY KEY,
    title VARCHAR(200) NOT NULL,
    category VARCHAR(80) NOT NULL,
    amount NUMERIC(10,2) NOT NULL,
    payment_mode VARCHAR(60) NOT NULL,
    recorded_by VARCHAR(120) NOT NULL,
    expense_date VARCHAR(20) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS inventory_items (
    id SERIAL PRIMARY KEY,
    name VARCHAR(160) NOT NULL,
    unit VARCHAR(30) NOT NULL,
    quantity NUMERIC(10,2) NOT NULL,
    min_threshold NUMERIC(10,2) NOT NULL,
    cost_per_unit NUMERIC(10,2) NOT NULL,
    supplier VARCHAR(160) NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS staff_members (
    id SERIAL PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    role VARCHAR(20) NOT NULL CHECK (role IN ('Owner', 'Manager', 'Chef', 'Cashier', 'Waiter')),
    pin_hash VARCHAR(255) NOT NULL DEFAULT '',
    active BOOLEAN NOT NULL DEFAULT TRUE,
    phone VARCHAR(40) NOT NULL DEFAULT '',
    shift VARCHAR(80) NOT NULL DEFAULT 'General',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS customers (
    id SERIAL PRIMARY KEY,
    name VARCHAR(160) NOT NULL,
    phone VARCHAR(40) NOT NULL DEFAULT '',
    email VARCHAR(160) NOT NULL DEFAULT '',
    visits INT NOT NULL DEFAULT 1,
    total_spent NUMERIC(10,2) NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    last_visit VARCHAR(30) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS reservations (
    id SERIAL PRIMARY KEY,
    customer_name VARCHAR(160) NOT NULL,
    customer_phone VARCHAR(40) NOT NULL DEFAULT '',
    party_size INT NOT NULL,
    table_number INT NULL,
    reservation_time VARCHAR(40) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'Confirmed' CHECK (status IN ('Confirmed', 'Seated', 'Completed', 'Cancelled')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS event_inquiries (
    id SERIAL PRIMARY KEY,
    event_type VARCHAR(120) NOT NULL,
    customer_name VARCHAR(160) NOT NULL,
    customer_phone VARCHAR(40) NOT NULL DEFAULT '',
    customer_email VARCHAR(160) NOT NULL DEFAULT '',
    guest_count INT NOT NULL,
    event_date VARCHAR(30) NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    status VARCHAR(20) NOT NULL DEFAULT 'New' CHECK (status IN ('New', 'Contacted', 'Booked')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS app_settings (
    setting_key VARCHAR(120) PRIMARY KEY,
    setting_value TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS schema_migrations (
    version VARCHAR(120) PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
];

function parseJsonField<T>(value: unknown, fallback: T): T {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  if (value && typeof value === 'object') {
    return value as T;
  }
  return fallback;
}

function shouldUsePostgresSsl(databaseUrl: string): boolean | { rejectUnauthorized: boolean } {
  const explicit = process.env.DATABASE_SSL?.trim().toLowerCase();
  if (explicit === 'false' || explicit === '0' || explicit === 'disable') {
    return false;
  }
  if (explicit === 'true' || explicit === '1' || explicit === 'require') {
    return { rejectUnauthorized: false };
  }
  try {
    const parsed = new URL(databaseUrl);
    const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
    if (sslMode === 'disable') return false;
    if (sslMode === 'require' || sslMode === 'prefer' || sslMode === 'verify-ca' || sslMode === 'verify-full') {
      return { rejectUnauthorized: false };
    }
    const host = parsed.hostname.toLowerCase();
    // External Render PostgreSQL URLs (*.render.com) require SSL; local/internal Render hostnames do not.
    if (host.endsWith('.render.com') || host.includes('neon.tech') || host.includes('supabase.co')) {
      return { rejectUnauthorized: false };
    }
  } catch {
    // Fallback to no SSL if URL parsing fails
  }
  return false;
}

export function createPostgresPool(databaseUrl: string): PgPool {
  const pool = new Pool({
    connectionString: databaseUrl,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ssl: shouldUsePostgresSsl(databaseUrl),
  });
  pool.on('error', (err) => {
    console.error('Unexpected PostgreSQL pool error:', err instanceof Error ? err.message : err);
  });
  return pool;
}

export class PostgresDatabaseEngine implements DatabaseEngine {
  mode: 'postgres' = 'postgres';
  private pool: PgPool;

  constructor(pool: PgPool) {
    this.pool = pool;
  }

  async initialize(): Promise<void> {
    for (const stmt of POSTGRES_SCHEMA_STATEMENTS) {
      await this.pool.query(stmt);
    }

    await this.runMigrations();

    const menuCountRes = await this.pool.query<{ cnt: string }>('SELECT COUNT(*) AS cnt FROM menu_items');
    const menuVersion = await this.getSetting('menu_seed_version');
    if (Number(menuCountRes.rows[0]?.cnt ?? 0) === 0 || menuVersion !== APPROVED_MENU_VERSION) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('DELETE FROM menu_items');
        for (const item of SEED_MENU_ITEMS) {
          await client.query(
            `INSERT INTO menu_items (id, name, category, subcategory, description, price_inr, badge, is_jain_available, is_vegan, prep_mins, image_url, available, sort_order)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
            [
              item.id,
              item.name,
              item.category,
              item.subcategory,
              item.description,
              item.priceInr,
              item.badge ?? null,
              Boolean(item.isJainAvailable),
              Boolean(item.isVegan),
              item.prepMins,
              item.imageUrl,
              Boolean(item.available),
              item.sortOrder,
            ]
          );
        }
        await client.query(
          `SELECT setval(pg_get_serial_sequence('menu_items', 'id'), COALESCE((SELECT MAX(id) FROM menu_items), 1), true)`
        );
        await client.query(
          `INSERT INTO app_settings (setting_key, setting_value, updated_at)
           VALUES ('menu_seed_version', $1, NOW())
           ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = NOW()`,
          [APPROVED_MENU_VERSION]
        );
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }

    const tableCountRes = await this.pool.query<{ cnt: string }>('SELECT COUNT(*) AS cnt FROM restaurant_tables');
    if (Number(tableCountRes.rows[0]?.cnt ?? 0) === 0) {
      for (const t of SEED_TABLES) {
        await this.pool.query(
          `INSERT INTO restaurant_tables (table_number, label, seats, status, guest_count, waiter_name)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (table_number) DO NOTHING`,
          [t.tableNumber, t.label, t.seats, t.status, t.guestCount, t.waiterName]
        );
      }
    }

    const staffCountRes = await this.pool.query<{ cnt: string }>('SELECT COUNT(*) AS cnt FROM staff_members');
    if (Number(staffCountRes.rows[0]?.cnt ?? 0) === 0) {
      for (const s of SEED_STAFF_ROSTER) {
        await this.pool.query(
          `INSERT INTO staff_members (name, role, pin_hash, active, phone, shift)
           VALUES ($1, $2, $3, TRUE, $4, $5)`,
          [s.name, s.role, s.initialPinHash, s.phone, s.shift]
        );
      }
      await this.setSetting('workspace_claimed', 'true');
      await this.setSetting('staff_passcodes_version', STAFF_PASSCODES_VERSION);
    } else {
      const currentPasscodesVer = await this.getSetting('staff_passcodes_version');
      if (currentPasscodesVer !== STAFF_PASSCODES_VERSION) {
        const hashByRole = new Map<StaffRole, string>();
        for (const s of SEED_STAFF_ROSTER) {
          hashByRole.set(s.role, s.initialPinHash);
        }
        const existingStaff = await this.listStaffWithHashes();
        for (const member of existingStaff) {
          const nextHash = hashByRole.get(member.role) ?? '';
          await this.pool.query('UPDATE staff_members SET pin_hash = $1 WHERE id = $2', [nextHash, member.id]);
        }
        await this.setSetting('workspace_claimed', 'true');
        await this.setSetting('staff_passcodes_version', STAFF_PASSCODES_VERSION);
      }
    }

    const invCountRes = await this.pool.query<{ cnt: string }>('SELECT COUNT(*) AS cnt FROM inventory_items');
    if (Number(invCountRes.rows[0]?.cnt ?? 0) === 0) {
      for (const inv of SEED_INVENTORY) {
        await this.createInventoryItem(inv);
      }
    }

    const expCountRes = await this.pool.query<{ cnt: string }>('SELECT COUNT(*) AS cnt FROM expenses');
    if (Number(expCountRes.rows[0]?.cnt ?? 0) === 0) {
      for (const exp of SEED_EXPENSES) {
        await this.createExpense(exp);
      }
    }

    const custCountRes = await this.pool.query<{ cnt: string }>('SELECT COUNT(*) AS cnt FROM customers');
    if (Number(custCountRes.rows[0]?.cnt ?? 0) === 0) {
      for (const cust of SEED_CUSTOMERS) {
        await this.pool.query(
          `INSERT INTO customers (name, phone, email, visits, total_spent, notes, last_visit)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [cust.name, cust.phone, cust.email, cust.visits, cust.totalSpent, cust.notes, cust.lastVisit]
        );
      }
    }

    const resCountRes = await this.pool.query<{ cnt: string }>('SELECT COUNT(*) AS cnt FROM reservations');
    if (Number(resCountRes.rows[0]?.cnt ?? 0) === 0) {
      for (const res of SEED_RESERVATIONS) {
        await this.createReservation(res);
      }
    }
  }

  async runMigrations(): Promise<void> {
    const migrationsDir = path.resolve(__dirname, 'migrations');
    if (!fs.existsSync(migrationsDir)) return;
    const files = fs
      .readdirSync(migrationsDir)
      .filter((file) => /^\d+_.+\.sql$/.test(file))
      .sort();

    for (const file of files) {
      const applied = await this.pool.query(
        'SELECT version FROM schema_migrations WHERE version = $1 LIMIT 1',
        [file]
      );
      if (applied.rows.length > 0) continue;

      const rawSql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      const statements = rawSql
        .split(/;\s*(?:\r?\n|$)/)
        .map((s) =>
          s
            .split(/\r?\n/)
            .filter((line) => !line.trim().startsWith('--'))
            .join('\n')
            .trim()
        )
        .filter(Boolean);

      for (const stmt of statements) {
        const pgStmt = stmt.replace(
          /^CREATE\s+(UNIQUE\s+)?INDEX\s+(?!IF\s+NOT\s+EXISTS\b)/i,
          (_, uniquePart) => `CREATE ${uniquePart ?? ''}INDEX IF NOT EXISTS `
        );
        await this.pool.query(pgStmt);
      }

      await this.pool.query(
        'INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING',
        [file]
      );
    }
  }

  async ping(): Promise<boolean> {
    await this.pool.query('SELECT 1');
    return true;
  }

  async getSetting(key: string): Promise<string | null> {
    const res = await this.pool.query<{ setting_value: string }>(
      'SELECT setting_value FROM app_settings WHERE setting_key = $1',
      [key]
    );
    return res.rows[0] ? String(res.rows[0].setting_value) : null;
  }

  async setSetting(key: string, value: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO app_settings (setting_key, setting_value, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = NOW()`,
      [key, value]
    );
  }

  private mapMenuRow(r: QueryResultRow): MenuItem {
    return {
      id: Number(r.id),
      name: String(r.name),
      category: r.category as MenuCategory,
      subcategory: String(r.subcategory),
      description: String(r.description),
      priceInr: Number(r.price_inr),
      badge: r.badge ? (String(r.badge) as DishBadge) : null,
      isJainAvailable: Boolean(r.is_jain_available),
      isVegan: Boolean(r.is_vegan),
      prepMins: Number(r.prep_mins),
      imageUrl: r.image_url ? String(r.image_url) : null,
      available: Boolean(r.available),
      sortOrder: Number(r.sort_order),
    };
  }

  async listMenu(includeUnavailable = true): Promise<MenuItem[]> {
    const sql = includeUnavailable
      ? 'SELECT * FROM menu_items ORDER BY sort_order ASC, id ASC'
      : 'SELECT * FROM menu_items WHERE available = TRUE ORDER BY sort_order ASC, id ASC';
    const res = await this.pool.query(sql);
    return res.rows.map((r) => this.mapMenuRow(r));
  }

  async createMenuItem(item: Omit<MenuItem, 'id'>): Promise<MenuItem> {
    const res = await this.pool.query(
      `INSERT INTO menu_items (name, category, subcategory, description, price_inr, badge, is_jain_available, is_vegan, prep_mins, image_url, available, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING *`,
      [
        item.name,
        item.category,
        item.subcategory,
        item.description,
        item.priceInr,
        item.badge ?? null,
        Boolean(item.isJainAvailable),
        Boolean(item.isVegan),
        item.prepMins,
        item.imageUrl,
        Boolean(item.available),
        item.sortOrder,
      ]
    );
    return this.mapMenuRow(res.rows[0]);
  }

  async updateMenuItem(id: number, patch: Partial<Omit<MenuItem, 'id'>>): Promise<MenuItem | null> {
    const existing = await this.pool.query('SELECT * FROM menu_items WHERE id = $1', [id]);
    if (!existing.rows[0]) return null;
    const current = this.mapMenuRow(existing.rows[0]);
    const next: MenuItem = { ...current, ...patch };
    const updated = await this.pool.query(
      `UPDATE menu_items
       SET name=$1, category=$2, subcategory=$3, description=$4, price_inr=$5, badge=$6,
           is_jain_available=$7, is_vegan=$8, prep_mins=$9, image_url=$10, available=$11, sort_order=$12
       WHERE id=$13
       RETURNING *`,
      [
        next.name,
        next.category,
        next.subcategory,
        next.description,
        next.priceInr,
        next.badge ?? null,
        Boolean(next.isJainAvailable),
        Boolean(next.isVegan),
        next.prepMins,
        next.imageUrl,
        Boolean(next.available),
        next.sortOrder,
        id,
      ]
    );
    return updated.rows[0] ? this.mapMenuRow(updated.rows[0]) : null;
  }

  async deleteMenuItem(id: number): Promise<boolean> {
    const res = await this.pool.query('DELETE FROM menu_items WHERE id = $1', [id]);
    return (res.rowCount ?? 0) > 0;
  }

  private mapTableRow(r: QueryResultRow): RestaurantTable {
    return {
      tableNumber: Number(r.table_number),
      label: String(r.label),
      seats: Number(r.seats),
      status: r.status as TableStatus,
      guestCount: Number(r.guest_count),
      waiterName: r.waiter_name ? String(r.waiter_name) : null,
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  async listTables(): Promise<RestaurantTable[]> {
    const res = await this.pool.query('SELECT * FROM restaurant_tables ORDER BY table_number ASC');
    return res.rows.map((r) => this.mapTableRow(r));
  }

  async updateTable(
    tableNumber: number,
    patch: Partial<Omit<RestaurantTable, 'tableNumber' | 'updatedAt'>>
  ): Promise<RestaurantTable | null> {
    const existing = await this.pool.query('SELECT * FROM restaurant_tables WHERE table_number = $1', [tableNumber]);
    if (!existing.rows[0]) return null;
    const current = this.mapTableRow(existing.rows[0]);
    const next = { ...current, ...patch };
    const updated = await this.pool.query(
      `UPDATE restaurant_tables
       SET label=$1, seats=$2, status=$3, guest_count=$4, waiter_name=$5, updated_at=NOW()
       WHERE table_number=$6
       RETURNING *`,
      [next.label, next.seats, next.status, next.guestCount, next.waiterName, tableNumber]
    );
    return this.mapTableRow(updated.rows[0]);
  }

  private mapOrderRow(r: QueryResultRow): KitchenOrder {
    return {
      id: Number(r.id),
      tableNumber: Number(r.table_number),
      status: r.status as OrderStatus,
      subtotal: Number(r.subtotal),
      gstAmount: Number(r.gst_amount),
      totalAmount: Number(r.total_amount),
      waiterName: r.waiter_name ? String(r.waiter_name) : null,
      notes: String(r.notes || ''),
      items: parseJsonField<OrderItem[]>(r.items_json, []),
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  async listOrders(tableNumber?: number): Promise<KitchenOrder[]> {
    if (typeof tableNumber === 'number') {
      const res = await this.pool.query('SELECT * FROM orders WHERE table_number = $1 ORDER BY id DESC', [tableNumber]);
      return res.rows.map((r) => this.mapOrderRow(r));
    }
    const res = await this.pool.query('SELECT * FROM orders ORDER BY id DESC LIMIT 200');
    return res.rows.map((r) => this.mapOrderRow(r));
  }

  async listActiveOrdersForTable(tableNumber: number): Promise<KitchenOrder[]> {
    const res = await this.pool.query(
      `SELECT * FROM orders
       WHERE table_number = $1 AND status IN ('New', 'Preparing', 'Ready', 'Served')
       ORDER BY id DESC`,
      [tableNumber]
    );
    return res.rows.map((r) => this.mapOrderRow(r));
  }

  async createOrder(input: { tableNumber: number; items: OrderItem[]; notes: string }): Promise<KitchenOrder> {
    const subtotal = Number(input.items.reduce((acc, i) => acc + i.priceInr * i.quantity, 0).toFixed(2));
    const gstAmount = Number((subtotal * 0.05).toFixed(2));
    const totalAmount = Number((subtotal + gstAmount).toFixed(2));
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const res = await client.query(
        `INSERT INTO orders (table_number, status, subtotal, gst_amount, total_amount, waiter_name, notes, items_json)
         VALUES ($1, 'New', $2, $3, $4, NULL, $5, $6::jsonb)
         RETURNING *`,
        [input.tableNumber, subtotal, gstAmount, totalAmount, input.notes, JSON.stringify(input.items)]
      );
      await client.query(
        `UPDATE restaurant_tables
         SET status = CASE WHEN status = 'Available' OR status = 'Reserved' THEN 'Occupied' ELSE status END,
             updated_at = NOW()
         WHERE table_number = $1`,
        [input.tableNumber]
      );
      await client.query('COMMIT');
      return this.mapOrderRow(res.rows[0]);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async updateOrderStatus(
    id: number,
    patch: { status?: OrderStatus; waiterName?: string | null }
  ): Promise<KitchenOrder | null> {
    const existing = await this.pool.query('SELECT * FROM orders WHERE id = $1', [id]);
    if (!existing.rows[0]) return null;
    const current = this.mapOrderRow(existing.rows[0]);
    const nextStatus = patch.status ?? current.status;
    const nextWaiter = patch.waiterName !== undefined ? patch.waiterName : current.waiterName;
    const updated = await this.pool.query(
      'UPDATE orders SET status = $1, waiter_name = $2, updated_at = NOW() WHERE id = $3 RETURNING *',
      [nextStatus, nextWaiter, id]
    );
    if (nextWaiter) {
      await this.pool.query(
        'UPDATE restaurant_tables SET waiter_name = $1, updated_at = NOW() WHERE table_number = $2',
        [nextWaiter, current.tableNumber]
      );
    }
    return this.mapOrderRow(updated.rows[0]);
  }

  private mapCallRow(r: QueryResultRow): TableCall {
    return {
      id: Number(r.id),
      tableNumber: Number(r.table_number),
      callType: r.call_type as CallType,
      status: r.status as CallStatus,
      assignedWaiter: r.assigned_waiter ? String(r.assigned_waiter) : null,
      createdAt: new Date(r.created_at).toISOString(),
      resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
    };
  }

  async listCalls(): Promise<TableCall[]> {
    const res = await this.pool.query('SELECT * FROM table_calls ORDER BY id DESC LIMIT 100');
    return res.rows.map((r) => this.mapCallRow(r));
  }

  async createCall(tableNumber: number, callType: CallType): Promise<TableCall> {
    const res = await this.pool.query(
      `INSERT INTO table_calls (table_number, call_type, status) VALUES ($1, $2, 'Open') RETURNING *`,
      [tableNumber, callType]
    );
    if (callType === 'Bill') {
      await this.pool.query(
        `UPDATE restaurant_tables SET status = 'Billing', updated_at = NOW() WHERE table_number = $1`,
        [tableNumber]
      );
    }
    return this.mapCallRow(res.rows[0]);
  }

  async updateCall(id: number, patch: { status: CallStatus; assignedWaiter?: string | null }): Promise<TableCall | null> {
    const existing = await this.pool.query('SELECT * FROM table_calls WHERE id = $1', [id]);
    if (!existing.rows[0]) return null;
    const resolvedAt = patch.status === 'Resolved' ? new Date() : null;
    const updated = await this.pool.query(
      `UPDATE table_calls
       SET status = $1, assigned_waiter = COALESCE($2, assigned_waiter), resolved_at = $3
       WHERE id = $4
       RETURNING *`,
      [patch.status, patch.assignedWaiter ?? null, resolvedAt, id]
    );
    return this.mapCallRow(updated.rows[0]);
  }

  private mapBillRow(r: QueryResultRow): BillRecord {
    return {
      id: Number(r.id),
      invoiceNumber: String(r.invoice_number),
      tableNumber: Number(r.table_number),
      orderIds: parseJsonField<number[]>(r.order_ids_json, []),
      subtotal: Number(r.subtotal),
      discountAmount: Number(r.discount_amount),
      parcelCharge: Number(r.parcel_charge),
      gstAmount: Number(r.gst_amount),
      totalAmount: Number(r.total_amount),
      paymentStatus: r.payment_status as PaymentStatus,
      paymentMethod: r.payment_method as PaymentMethod,
      customerName: String(r.customer_name),
      customerPhone: String(r.customer_phone),
      cashierName: String(r.cashier_name),
      items: parseJsonField<OrderItem[]>(r.items_json, []),
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async listBills(): Promise<BillRecord[]> {
    const res = await this.pool.query('SELECT * FROM bills ORDER BY id DESC LIMIT 200');
    return res.rows.map((r) => this.mapBillRow(r));
  }

  async createBill(input: {
    tableNumber: number;
    discountAmount: number;
    parcelCharge: number;
    paymentMethod: PaymentMethod;
    paymentStatus: PaymentStatus;
    customerName: string;
    customerPhone: string;
    cashierName: string;
    closeTable: boolean;
  }): Promise<BillRecord> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const orderRows = await client.query(
        `SELECT * FROM orders
         WHERE table_number = $1 AND status IN ('New', 'Preparing', 'Ready', 'Served')
         ORDER BY id ASC`,
        [input.tableNumber]
      );
      const activeOrders = orderRows.rows.map((r) => this.mapOrderRow(r));
      const itemMap = new Map<string, OrderItem>();
      for (const order of activeOrders) {
        for (const item of order.items) {
          const key = `${item.menuItemId}:${item.name}:${item.priceInr}`;
          const prev = itemMap.get(key);
          if (prev) {
            prev.quantity += item.quantity;
          } else {
            itemMap.set(key, { ...item });
          }
        }
      }
      const items = Array.from(itemMap.values());
      const subtotal = Number(items.reduce((acc, i) => acc + i.priceInr * i.quantity, 0).toFixed(2));
      const discountAmount = Math.max(0, Math.min(subtotal, Number(input.discountAmount.toFixed(2))));
      const parcelCharge = Math.max(0, Number(input.parcelCharge.toFixed(2)));
      const taxable = Math.max(0, subtotal - discountAmount + parcelCharge);
      const gstAmount = Number((taxable * 0.05).toFixed(2));
      const totalAmount = Number((taxable + gstAmount).toFixed(2));
      const orderIds = activeOrders.map((o) => o.id);
      const invoiceNumber = `MM-${new Date().toISOString().slice(2, 10).replaceAll('-', '')}-${Math.floor(1000 + Math.random() * 9000)}`;

      const inserted = await client.query(
        `INSERT INTO bills (
           invoice_number, table_number, order_ids_json, subtotal, discount_amount, parcel_charge,
           gst_amount, total_amount, payment_status, payment_method, customer_name, customer_phone,
           cashier_name, items_json
         )
         VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb)
         RETURNING *`,
        [
          invoiceNumber,
          input.tableNumber,
          JSON.stringify(orderIds),
          subtotal,
          discountAmount,
          parcelCharge,
          gstAmount,
          totalAmount,
          input.paymentStatus,
          input.paymentMethod,
          input.customerName || 'Walk-in Guest',
          input.customerPhone || '',
          input.cashierName,
          JSON.stringify(items),
        ]
      );

      if (input.closeTable) {
        if (orderIds.length > 0) {
          await client.query(`UPDATE orders SET status = 'Paid', updated_at = NOW() WHERE id = ANY($1::int[])`, [
            orderIds,
          ]);
        }
        await client.query(
          `UPDATE table_calls
           SET status = 'Resolved', resolved_at = NOW()
           WHERE table_number = $1 AND status IN ('Open', 'Acknowledged')`,
          [input.tableNumber]
        );
        await client.query(
          `UPDATE restaurant_tables
           SET status = 'Available', guest_count = 0, waiter_name = NULL, updated_at = NOW()
           WHERE table_number = $1`,
          [input.tableNumber]
        );
      } else {
        await client.query(
          `UPDATE restaurant_tables SET status = 'Billing', updated_at = NOW() WHERE table_number = $1`,
          [input.tableNumber]
        );
      }

      if (input.customerName && input.customerName.trim().toLowerCase() !== 'walk-in guest') {
        await this.upsertCustomerWithQuery(client, {
          name: input.customerName.trim(),
          phone: input.customerPhone.trim(),
          spentDelta: input.paymentStatus === 'Paid' ? totalAmount : 0,
        });
      }

      await client.query('COMMIT');
      return this.mapBillRow(inserted.rows[0]);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async updateBillStatus(
    id: number,
    paymentStatus: PaymentStatus,
    paymentMethod: PaymentMethod
  ): Promise<BillRecord | null> {
    const res = await this.pool.query(
      'UPDATE bills SET payment_status = $1, payment_method = $2 WHERE id = $3 RETURNING *',
      [paymentStatus, paymentMethod, id]
    );
    return res.rows[0] ? this.mapBillRow(res.rows[0]) : null;
  }

  async listExpenses(): Promise<ExpenseRecord[]> {
    const res = await this.pool.query('SELECT * FROM expenses ORDER BY id DESC LIMIT 200');
    return res.rows.map((r) => ({
      id: Number(r.id),
      title: String(r.title),
      category: String(r.category),
      amount: Number(r.amount),
      paymentMode: String(r.payment_mode),
      recordedBy: String(r.recorded_by),
      expenseDate: String(r.expense_date),
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  async createExpense(input: Omit<ExpenseRecord, 'id' | 'createdAt'>): Promise<ExpenseRecord> {
    const res = await this.pool.query(
      `INSERT INTO expenses (title, category, amount, payment_mode, recorded_by, expense_date)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [input.title, input.category, input.amount, input.paymentMode, input.recordedBy, input.expenseDate]
    );
    const r = res.rows[0];
    return {
      id: Number(r.id),
      title: String(r.title),
      category: String(r.category),
      amount: Number(r.amount),
      paymentMode: String(r.payment_mode),
      recordedBy: String(r.recorded_by),
      expenseDate: String(r.expense_date),
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async listInventory(): Promise<InventoryItem[]> {
    const res = await this.pool.query('SELECT * FROM inventory_items ORDER BY id ASC');
    return res.rows.map((r) => ({
      id: Number(r.id),
      name: String(r.name),
      unit: String(r.unit),
      quantity: Number(r.quantity),
      minThreshold: Number(r.min_threshold),
      costPerUnit: Number(r.cost_per_unit),
      supplier: String(r.supplier),
      updatedAt: new Date(r.updated_at).toISOString(),
    }));
  }

  async createInventoryItem(input: Omit<InventoryItem, 'id' | 'updatedAt'>): Promise<InventoryItem> {
    const res = await this.pool.query(
      `INSERT INTO inventory_items (name, unit, quantity, min_threshold, cost_per_unit, supplier)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [input.name, input.unit, input.quantity, input.minThreshold, input.costPerUnit, input.supplier]
    );
    const r = res.rows[0];
    return {
      id: Number(r.id),
      name: String(r.name),
      unit: String(r.unit),
      quantity: Number(r.quantity),
      minThreshold: Number(r.min_threshold),
      costPerUnit: Number(r.cost_per_unit),
      supplier: String(r.supplier),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  async adjustInventory(id: number, quantity: number, minThreshold?: number): Promise<InventoryItem | null> {
    const existing = await this.pool.query('SELECT * FROM inventory_items WHERE id = $1', [id]);
    if (!existing.rows[0]) return null;
    const nextThreshold = minThreshold !== undefined ? minThreshold : Number(existing.rows[0].min_threshold);
    const updated = await this.pool.query(
      'UPDATE inventory_items SET quantity = $1, min_threshold = $2, updated_at = NOW() WHERE id = $3 RETURNING *',
      [Math.max(0, quantity), nextThreshold, id]
    );
    const r = updated.rows[0];
    return {
      id: Number(r.id),
      name: String(r.name),
      unit: String(r.unit),
      quantity: Number(r.quantity),
      minThreshold: Number(r.min_threshold),
      costPerUnit: Number(r.cost_per_unit),
      supplier: String(r.supplier),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  private mapStaffRow(r: QueryResultRow): StaffWithHash {
    return {
      id: Number(r.id),
      name: String(r.name),
      role: r.role as StaffRole,
      pinHash: String(r.pin_hash || ''),
      active: Boolean(r.active),
      phone: String(r.phone || ''),
      shift: String(r.shift || 'General'),
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async listStaff(): Promise<StaffMember[]> {
    const all = await this.listStaffWithHashes();
    return all.map(({ pinHash: _unused, ...rest }) => rest);
  }

  async listStaffWithHashes(): Promise<StaffWithHash[]> {
    const res = await this.pool.query('SELECT * FROM staff_members ORDER BY id ASC');
    return res.rows.map((r) => this.mapStaffRow(r));
  }

  async findStaffById(id: number): Promise<StaffWithHash | null> {
    const res = await this.pool.query('SELECT * FROM staff_members WHERE id = $1', [id]);
    return res.rows[0] ? this.mapStaffRow(res.rows[0]) : null;
  }

  async createStaff(input: {
    name: string;
    role: StaffRole;
    phone: string;
    shift: string;
    passcode: string;
  }): Promise<StaffMember> {
    const pinHash = hashPasscode(input.passcode);
    const res = await this.pool.query(
      `INSERT INTO staff_members (name, role, pin_hash, active, phone, shift)
       VALUES ($1, $2, $3, TRUE, $4, $5)
       RETURNING *`,
      [input.name, input.role, pinHash, input.phone, input.shift]
    );
    const { pinHash: _unused, ...rest } = this.mapStaffRow(res.rows[0]);
    return rest;
  }

  async updateStaff(
    id: number,
    patch: { name?: string; role?: StaffRole; active?: boolean; phone?: string; shift?: string; passcode?: string }
  ): Promise<StaffMember | null> {
    const current = await this.findStaffById(id);
    if (!current) return null;
    const nextHash = patch.passcode ? hashPasscode(patch.passcode) : current.pinHash;
    const res = await this.pool.query(
      `UPDATE staff_members
       SET name=$1, role=$2, active=$3, phone=$4, shift=$5, pin_hash=$6
       WHERE id=$7
       RETURNING *`,
      [
        patch.name ?? current.name,
        patch.role ?? current.role,
        patch.active !== undefined ? Boolean(patch.active) : current.active,
        patch.phone ?? current.phone,
        patch.shift ?? current.shift,
        nextHash,
        id,
      ]
    );
    const { pinHash: _unused, ...rest } = this.mapStaffRow(res.rows[0]);
    return rest;
  }

  async claimAllUnsetStaffPasscodes(passcode: string): Promise<void> {
    const rows = await this.listStaffWithHashes();
    const hashed = hashPasscode(passcode);
    for (const s of rows) {
      if (!s.pinHash) {
        await this.pool.query('UPDATE staff_members SET pin_hash = $1 WHERE id = $2', [hashed, s.id]);
      }
    }
    await this.setSetting('workspace_claimed', 'true');
  }

  async listCustomers(): Promise<CustomerRecord[]> {
    const res = await this.pool.query('SELECT * FROM customers ORDER BY id DESC');
    return res.rows.map((r) => ({
      id: Number(r.id),
      name: String(r.name),
      phone: String(r.phone || ''),
      email: String(r.email || ''),
      visits: Number(r.visits),
      totalSpent: Number(r.total_spent),
      notes: String(r.notes || ''),
      lastVisit: String(r.last_visit),
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  async upsertCustomer(input: {
    name: string;
    phone: string;
    email?: string;
    notes?: string;
    spentDelta?: number;
  }): Promise<CustomerRecord> {
    return this.upsertCustomerWithQuery(this.pool, input);
  }

  private async upsertCustomerWithQuery(
    queryable: Pick<PgPool, 'query'>,
    input: {
      name: string;
      phone: string;
      email?: string;
      notes?: string;
      spentDelta?: number;
    }
  ): Promise<CustomerRecord> {
    const existingRes = input.phone
      ? await queryable.query('SELECT * FROM customers WHERE phone = $1 LIMIT 1', [input.phone])
      : await queryable.query('SELECT * FROM customers WHERE LOWER(name) = LOWER($1) LIMIT 1', [input.name]);
    const today = new Date().toISOString().slice(0, 10);
    if (existingRes.rows[0]) {
      const existing = existingRes.rows[0];
      const nextVisits = Number(existing.visits) + 1;
      const nextSpent = Number(existing.total_spent) + (input.spentDelta ?? 0);
      const updated = await queryable.query(
        `UPDATE customers
         SET name=$1, email=COALESCE(NULLIF($2, ''), email), visits=$3, total_spent=$4,
             notes=COALESCE(NULLIF($5, ''), notes), last_visit=$6
         WHERE id=$7
         RETURNING *`,
        [input.name, input.email ?? '', nextVisits, nextSpent, input.notes ?? '', today, existing.id]
      );
      const r = updated.rows[0];
      return {
        id: Number(r.id),
        name: String(r.name),
        phone: String(r.phone || ''),
        email: String(r.email || ''),
        visits: Number(r.visits),
        totalSpent: Number(r.total_spent),
        notes: String(r.notes || ''),
        lastVisit: String(r.last_visit),
        createdAt: new Date(r.created_at).toISOString(),
      };
    }
    const inserted = await queryable.query(
      `INSERT INTO customers (name, phone, email, visits, total_spent, notes, last_visit)
       VALUES ($1, $2, $3, 1, $4, $5, $6)
       RETURNING *`,
      [input.name, input.phone, input.email ?? '', input.spentDelta ?? 0, input.notes ?? '', today]
    );
    const r = inserted.rows[0];
    return {
      id: Number(r.id),
      name: String(r.name),
      phone: String(r.phone || ''),
      email: String(r.email || ''),
      visits: Number(r.visits),
      totalSpent: Number(r.total_spent),
      notes: String(r.notes || ''),
      lastVisit: String(r.last_visit),
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async listReservations(): Promise<ReservationRecord[]> {
    const res = await this.pool.query('SELECT * FROM reservations ORDER BY id DESC');
    return res.rows.map((r) => ({
      id: Number(r.id),
      customerName: String(r.customer_name),
      customerPhone: String(r.customer_phone),
      partySize: Number(r.party_size),
      tableNumber: r.table_number !== null ? Number(r.table_number) : null,
      reservationTime: String(r.reservation_time),
      status: r.status as ReservationStatus,
      notes: String(r.notes || ''),
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  async createReservation(input: Omit<ReservationRecord, 'id' | 'createdAt'>): Promise<ReservationRecord> {
    const inserted = await this.pool.query(
      `INSERT INTO reservations (customer_name, customer_phone, party_size, table_number, reservation_time, status, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        input.customerName,
        input.customerPhone,
        input.partySize,
        input.tableNumber,
        input.reservationTime,
        input.status,
        input.notes,
      ]
    );
    if (input.tableNumber && input.status === 'Confirmed') {
      await this.pool.query(
        `UPDATE restaurant_tables
         SET status = CASE WHEN status = 'Available' THEN 'Reserved' ELSE status END, updated_at = NOW()
         WHERE table_number = $1`,
        [input.tableNumber]
      );
    }
    const r = inserted.rows[0];
    return {
      id: Number(r.id),
      customerName: String(r.customer_name),
      customerPhone: String(r.customer_phone),
      partySize: Number(r.party_size),
      tableNumber: r.table_number !== null ? Number(r.table_number) : null,
      reservationTime: String(r.reservation_time),
      status: r.status as ReservationStatus,
      notes: String(r.notes || ''),
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async updateReservationStatus(id: number, status: ReservationStatus): Promise<ReservationRecord | null> {
    const res = await this.pool.query('UPDATE reservations SET status = $1 WHERE id = $2 RETURNING *', [status, id]);
    const r = res.rows[0];
    if (!r) return null;
    if (r.table_number) {
      if (status === 'Seated') {
        await this.pool.query(
          `UPDATE restaurant_tables SET status = 'Occupied', updated_at = NOW() WHERE table_number = $1`,
          [r.table_number]
        );
      } else if (status === 'Cancelled' || status === 'Completed') {
        await this.pool.query(
          `UPDATE restaurant_tables SET status = 'Available', updated_at = NOW() WHERE table_number = $1 AND status = 'Reserved'`,
          [r.table_number]
        );
      }
    }
    return {
      id: Number(r.id),
      customerName: String(r.customer_name),
      customerPhone: String(r.customer_phone),
      partySize: Number(r.party_size),
      tableNumber: r.table_number !== null ? Number(r.table_number) : null,
      reservationTime: String(r.reservation_time),
      status: r.status as ReservationStatus,
      notes: String(r.notes || ''),
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async listEventInquiries(): Promise<EventInquiry[]> {
    const res = await this.pool.query('SELECT * FROM event_inquiries ORDER BY id DESC');
    return res.rows.map((r) => ({
      id: Number(r.id),
      eventType: String(r.event_type),
      customerName: String(r.customer_name),
      customerPhone: String(r.customer_phone || ''),
      customerEmail: String(r.customer_email || ''),
      guestCount: Number(r.guest_count),
      eventDate: String(r.event_date),
      notes: String(r.notes || ''),
      status: r.status as EventInquiryStatus,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  async createEventInquiry(input: Omit<EventInquiry, 'id' | 'status' | 'createdAt'>): Promise<EventInquiry> {
    const res = await this.pool.query(
      `INSERT INTO event_inquiries (event_type, customer_name, customer_phone, customer_email, guest_count, event_date, notes, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'New')
       RETURNING *`,
      [
        input.eventType,
        input.customerName,
        input.customerPhone,
        input.customerEmail,
        input.guestCount,
        input.eventDate,
        input.notes,
      ]
    );
    const r = res.rows[0];
    return {
      id: Number(r.id),
      eventType: String(r.event_type),
      customerName: String(r.customer_name),
      customerPhone: String(r.customer_phone || ''),
      customerEmail: String(r.customer_email || ''),
      guestCount: Number(r.guest_count),
      eventDate: String(r.event_date),
      notes: String(r.notes || ''),
      status: r.status as EventInquiryStatus,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async updateEventInquiryStatus(id: number, status: EventInquiryStatus): Promise<EventInquiry | null> {
    const res = await this.pool.query('UPDATE event_inquiries SET status = $1 WHERE id = $2 RETURNING *', [
      status,
      id,
    ]);
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: Number(r.id),
      eventType: String(r.event_type),
      customerName: String(r.customer_name),
      customerPhone: String(r.customer_phone || ''),
      customerEmail: String(r.customer_email || ''),
      guestCount: Number(r.guest_count),
      eventDate: String(r.event_date),
      notes: String(r.notes || ''),
      status: r.status as EventInquiryStatus,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async deleteGuestData(input: { tableNumber?: number; email?: string; phone?: string }): Promise<{ removedRecords: number }> {
    let removedRecords = 0;
    if (input.email) {
      const evRes = await this.pool.query(
        'DELETE FROM event_inquiries WHERE LOWER(customer_email) = LOWER($1)',
        [input.email]
      );
      const custRes = await this.pool.query('DELETE FROM customers WHERE LOWER(email) = LOWER($1)', [input.email]);
      removedRecords += (evRes.rowCount ?? 0) + (custRes.rowCount ?? 0);
    }
    if (input.phone) {
      const evRes = await this.pool.query('DELETE FROM event_inquiries WHERE customer_phone = $1', [input.phone]);
      const resRes = await this.pool.query('DELETE FROM reservations WHERE customer_phone = $1', [input.phone]);
      const custRes = await this.pool.query('DELETE FROM customers WHERE phone = $1', [input.phone]);
      removedRecords += (evRes.rowCount ?? 0) + (resRes.rowCount ?? 0) + (custRes.rowCount ?? 0);
    }
    if (typeof input.tableNumber === 'number') {
      const callRes = await this.pool.query('DELETE FROM table_calls WHERE table_number = $1', [input.tableNumber]);
      removedRecords += callRes.rowCount ?? 0;
    }
    return { removedRecords };
  }
}
