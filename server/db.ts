import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import type { Pool, RowDataPacket, ResultSetHeader } from 'mysql2/promise';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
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

export interface StaffWithHash extends StaffMember {
  pinHash: string;
}

export interface DatabaseEngine {
  mode: 'mysql' | 'memory';
  ping(): Promise<boolean>;
  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string): Promise<void>;

  // Menu
  listMenu(includeUnavailable?: boolean): Promise<MenuItem[]>;
  createMenuItem(item: Omit<MenuItem, 'id'>): Promise<MenuItem>;
  updateMenuItem(id: number, patch: Partial<Omit<MenuItem, 'id'>>): Promise<MenuItem | null>;
  deleteMenuItem(id: number): Promise<boolean>;

  // Tables
  listTables(): Promise<RestaurantTable[]>;
  updateTable(tableNumber: number, patch: Partial<Omit<RestaurantTable, 'tableNumber' | 'updatedAt'>>): Promise<RestaurantTable | null>;

  // Orders
  listOrders(tableNumber?: number): Promise<KitchenOrder[]>;
  listActiveOrdersForTable(tableNumber: number): Promise<KitchenOrder[]>;
  createOrder(input: {
    tableNumber: number;
    items: OrderItem[];
    notes: string;
  }): Promise<KitchenOrder>;
  updateOrderStatus(
    id: number,
    patch: { status?: OrderStatus; waiterName?: string | null }
  ): Promise<KitchenOrder | null>;

  // Table Calls
  listCalls(): Promise<TableCall[]>;
  createCall(tableNumber: number, callType: CallType): Promise<TableCall>;
  updateCall(
    id: number,
    patch: { status: CallStatus; assignedWaiter?: string | null }
  ): Promise<TableCall | null>;

  // Bills
  listBills(): Promise<BillRecord[]>;
  createBill(input: {
    tableNumber: number;
    discountAmount: number;
    parcelCharge: number;
    paymentMethod: PaymentMethod;
    paymentStatus: PaymentStatus;
    customerName: string;
    customerPhone: string;
    cashierName: string;
    closeTable: boolean;
  }): Promise<BillRecord>;
  updateBillStatus(id: number, paymentStatus: PaymentStatus, paymentMethod: PaymentMethod): Promise<BillRecord | null>;

  // Expenses
  listExpenses(): Promise<ExpenseRecord[]>;
  createExpense(input: Omit<ExpenseRecord, 'id' | 'createdAt'>): Promise<ExpenseRecord>;

  // Inventory
  listInventory(): Promise<InventoryItem[]>;
  createInventoryItem(input: Omit<InventoryItem, 'id' | 'updatedAt'>): Promise<InventoryItem>;
  adjustInventory(id: number, quantity: number, minThreshold?: number): Promise<InventoryItem | null>;

  // Staff
  listStaff(): Promise<StaffMember[]>;
  listStaffWithHashes(): Promise<StaffWithHash[]>;
  findStaffById(id: number): Promise<StaffWithHash | null>;
  createStaff(input: { name: string; role: StaffRole; phone: string; shift: string; passcode: string }): Promise<StaffMember>;
  updateStaff(id: number, patch: { name?: string; role?: StaffRole; active?: boolean; phone?: string; shift?: string; passcode?: string }): Promise<StaffMember | null>;
  claimAllUnsetStaffPasscodes(passcode: string): Promise<void>;

  // Customers CRM
  listCustomers(): Promise<CustomerRecord[]>;
  upsertCustomer(input: { name: string; phone: string; email?: string; notes?: string; spentDelta?: number }): Promise<CustomerRecord>;

  // Reservations
  listReservations(): Promise<ReservationRecord[]>;
  createReservation(input: Omit<ReservationRecord, 'id' | 'createdAt'>): Promise<ReservationRecord>;
  updateReservationStatus(id: number, status: ReservationStatus): Promise<ReservationRecord | null>;

  // Event Inquiries
  listEventInquiries(): Promise<EventInquiry[]>;
  createEventInquiry(input: Omit<EventInquiry, 'id' | 'status' | 'createdAt'>): Promise<EventInquiry>;
  updateEventInquiryStatus(id: number, status: EventInquiryStatus): Promise<EventInquiry | null>;

  // Privacy Delete My Data
  deleteGuestData(input: { tableNumber?: number; email?: string; phone?: string }): Promise<{ removedRecords: number }>;
}

const MYSQL_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS menu_items (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(160) NOT NULL,
    category ENUM('Food', 'Drinks', 'Desserts') NOT NULL,
    subcategory VARCHAR(80) NOT NULL,
    description TEXT NOT NULL,
    price_inr DECIMAL(10,2) NOT NULL,
    badge VARCHAR(30) NULL,
    is_jain_available TINYINT(1) NOT NULL DEFAULT 0,
    is_vegan TINYINT(1) NOT NULL DEFAULT 0,
    prep_mins INT NOT NULL DEFAULT 12,
    image_url VARCHAR(500) NULL,
    available TINYINT(1) NOT NULL DEFAULT 1,
    sort_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS restaurant_tables (
    table_number INT PRIMARY KEY,
    label VARCHAR(40) NOT NULL,
    seats INT NOT NULL DEFAULT 4,
    status ENUM('Available', 'Occupied', 'Billing', 'Reserved') NOT NULL DEFAULT 'Available',
    guest_count INT NOT NULL DEFAULT 0,
    waiter_name VARCHAR(120) NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS orders (
    id INT AUTO_INCREMENT PRIMARY KEY,
    table_number INT NOT NULL,
    status ENUM('New', 'Preparing', 'Ready', 'Served', 'Paid', 'Cancelled') NOT NULL DEFAULT 'New',
    subtotal DECIMAL(10,2) NOT NULL,
    gst_amount DECIMAL(10,2) NOT NULL,
    total_amount DECIMAL(10,2) NOT NULL,
    waiter_name VARCHAR(120) NULL,
    notes TEXT NOT NULL,
    items_json JSON NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS table_calls (
    id INT AUTO_INCREMENT PRIMARY KEY,
    table_number INT NOT NULL,
    call_type ENUM('Waiter', 'Bill') NOT NULL,
    status ENUM('Open', 'Acknowledged', 'Resolved') NOT NULL DEFAULT 'Open',
    assigned_waiter VARCHAR(120) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    resolved_at TIMESTAMP NULL
  )`,
  `CREATE TABLE IF NOT EXISTS bills (
    id INT AUTO_INCREMENT PRIMARY KEY,
    invoice_number VARCHAR(60) NOT NULL UNIQUE,
    table_number INT NOT NULL,
    order_ids_json JSON NOT NULL,
    subtotal DECIMAL(10,2) NOT NULL,
    discount_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
    parcel_charge DECIMAL(10,2) NOT NULL DEFAULT 0,
    gst_amount DECIMAL(10,2) NOT NULL,
    total_amount DECIMAL(10,2) NOT NULL,
    payment_status ENUM('Paid', 'Pending', 'Payment Failed') NOT NULL DEFAULT 'Paid',
    payment_method ENUM('Cash', 'UPI', 'Card', 'Credit', 'Pending', 'Payment Failed') NOT NULL DEFAULT 'Cash',
    customer_name VARCHAR(160) NOT NULL DEFAULT 'Walk-in Guest',
    customer_phone VARCHAR(40) NOT NULL DEFAULT '',
    cashier_name VARCHAR(120) NOT NULL,
    items_json JSON NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS expenses (
    id INT AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(200) NOT NULL,
    category VARCHAR(80) NOT NULL,
    amount DECIMAL(10,2) NOT NULL,
    payment_mode VARCHAR(60) NOT NULL,
    recorded_by VARCHAR(120) NOT NULL,
    expense_date VARCHAR(20) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS inventory_items (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(160) NOT NULL,
    unit VARCHAR(30) NOT NULL,
    quantity DECIMAL(10,2) NOT NULL,
    min_threshold DECIMAL(10,2) NOT NULL,
    cost_per_unit DECIMAL(10,2) NOT NULL,
    supplier VARCHAR(160) NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS staff_members (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    role ENUM('Owner', 'Manager', 'Chef', 'Cashier', 'Waiter') NOT NULL,
    pin_hash VARCHAR(255) NOT NULL DEFAULT '',
    active TINYINT(1) NOT NULL DEFAULT 1,
    phone VARCHAR(40) NOT NULL DEFAULT '',
    shift VARCHAR(80) NOT NULL DEFAULT 'General',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS customers (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(160) NOT NULL,
    phone VARCHAR(40) NOT NULL DEFAULT '',
    email VARCHAR(160) NOT NULL DEFAULT '',
    visits INT NOT NULL DEFAULT 1,
    total_spent DECIMAL(10,2) NOT NULL DEFAULT 0,
    notes TEXT NOT NULL,
    last_visit VARCHAR(30) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS reservations (
    id INT AUTO_INCREMENT PRIMARY KEY,
    customer_name VARCHAR(160) NOT NULL,
    customer_phone VARCHAR(40) NOT NULL,
    party_size INT NOT NULL,
    table_number INT NULL,
    reservation_time VARCHAR(40) NOT NULL,
    status ENUM('Confirmed', 'Seated', 'Completed', 'Cancelled') NOT NULL DEFAULT 'Confirmed',
    notes TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS event_inquiries (
    id INT AUTO_INCREMENT PRIMARY KEY,
    event_type VARCHAR(120) NOT NULL,
    customer_name VARCHAR(160) NOT NULL,
    customer_phone VARCHAR(40) NOT NULL DEFAULT '',
    customer_email VARCHAR(160) NOT NULL DEFAULT '',
    guest_count INT NOT NULL,
    event_date VARCHAR(30) NOT NULL,
    notes TEXT NOT NULL,
    status ENUM('New', 'Contacted', 'Booked') NOT NULL DEFAULT 'New',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS app_settings (
    setting_key VARCHAR(120) PRIMARY KEY,
    setting_value TEXT NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS schema_migrations (
    version VARCHAR(120) PRIMARY KEY,
    applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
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

class MySqlDatabaseEngine implements DatabaseEngine {
  mode: 'mysql' = 'mysql';
  private pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async initialize(): Promise<void> {
    for (const stmt of MYSQL_SCHEMA_STATEMENTS) {
      await this.pool.execute(stmt);
    }

    // Ensure badge column exists when upgrading older MySQL schemas
    const [badgeCol] = await this.pool.execute<RowDataPacket[]>(
      `SHOW COLUMNS FROM menu_items LIKE 'badge'`
    );
    if (badgeCol.length === 0) {
      await this.pool.execute(`ALTER TABLE menu_items ADD COLUMN badge VARCHAR(30) NULL AFTER price_inr`);
    }

    await this.runMigrations();

    const [menuCountRows] = await this.pool.execute<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM menu_items');
    const menuVersion = await this.getSetting('menu_seed_version');
    if (Number(menuCountRows[0]?.cnt ?? 0) === 0 || menuVersion !== APPROVED_MENU_VERSION) {
      await this.pool.execute('DELETE FROM menu_items');
      for (const item of SEED_MENU_ITEMS) {
        await this.pool.execute(
          `INSERT INTO menu_items (id, name, category, subcategory, description, price_inr, badge, is_jain_available, is_vegan, prep_mins, image_url, available, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            item.id,
            item.name,
            item.category,
            item.subcategory,
            item.description,
            item.priceInr,
            item.badge ?? null,
            item.isJainAvailable ? 1 : 0,
            item.isVegan ? 1 : 0,
            item.prepMins,
            item.imageUrl,
            item.available ? 1 : 0,
            item.sortOrder,
          ]
        );
      }
      await this.setSetting('menu_seed_version', APPROVED_MENU_VERSION);
    }

    const [tableCountRows] = await this.pool.execute<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM restaurant_tables');
    if (Number(tableCountRows[0]?.cnt ?? 0) === 0) {
      for (const t of SEED_TABLES) {
        await this.pool.execute(
          'INSERT INTO restaurant_tables (table_number, label, seats, status, guest_count, waiter_name) VALUES (?, ?, ?, ?, ?, ?)',
          [t.tableNumber, t.label, t.seats, t.status, t.guestCount, t.waiterName]
        );
      }
    }

    const [staffCountRows] = await this.pool.execute<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM staff_members');
    if (Number(staffCountRows[0]?.cnt ?? 0) === 0) {
      for (const s of SEED_STAFF_ROSTER) {
        await this.pool.execute(
          'INSERT INTO staff_members (name, role, pin_hash, active, phone, shift) VALUES (?, ?, ?, 1, ?, ?)',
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
          await this.pool.execute('UPDATE staff_members SET pin_hash = ? WHERE id = ?', [nextHash, member.id]);
        }
        await this.setSetting('workspace_claimed', 'true');
        await this.setSetting('staff_passcodes_version', STAFF_PASSCODES_VERSION);
      }
    }

    const [invCountRows] = await this.pool.execute<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM inventory_items');
    if (Number(invCountRows[0]?.cnt ?? 0) === 0) {
      for (const inv of SEED_INVENTORY) {
        await this.createInventoryItem(inv);
      }
    }

    const [expCountRows] = await this.pool.execute<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM expenses');
    if (Number(expCountRows[0]?.cnt ?? 0) === 0) {
      for (const exp of SEED_EXPENSES) {
        await this.createExpense(exp);
      }
    }

    const [custCountRows] = await this.pool.execute<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM customers');
    if (Number(custCountRows[0]?.cnt ?? 0) === 0) {
      for (const cust of SEED_CUSTOMERS) {
        await this.pool.execute(
          'INSERT INTO customers (name, phone, email, visits, total_spent, notes, last_visit) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [cust.name, cust.phone, cust.email, cust.visits, cust.totalSpent, cust.notes, cust.lastVisit]
        );
      }
    }

    const [resCountRows] = await this.pool.execute<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM reservations');
    if (Number(resCountRows[0]?.cnt ?? 0) === 0) {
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
      const [applied] = await this.pool.execute<RowDataPacket[]>(
        'SELECT version FROM schema_migrations WHERE version = ? LIMIT 1',
        [file]
      );
      if (applied.length > 0) continue;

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
        const indexMatch = stmt.match(/^CREATE\s+(?:UNIQUE\s+)?INDEX\s+`?(\w+)`?\s+ON\s+`?(\w+)`?/i);
        if (indexMatch) {
          const [, indexName, tableName] = indexMatch;
          const [existingIdx] = await this.pool.execute<RowDataPacket[]>(
            `SELECT 1 FROM information_schema.statistics
             WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ? LIMIT 1`,
            [tableName, indexName]
          );
          if (existingIdx.length > 0) continue;
        }
        await this.pool.execute(stmt);
      }

      await this.pool.execute('INSERT INTO schema_migrations (version) VALUES (?)', [file]);
    }
  }

  async ping(): Promise<boolean> {
    await this.pool.query('SELECT 1');
    return true;
  }

  async getSetting(key: string): Promise<string | null> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      'SELECT setting_value FROM app_settings WHERE setting_key = ?',
      [key]
    );
    return rows[0] ? String(rows[0].setting_value) : null;
  }

  async setSetting(key: string, value: string): Promise<void> {
    await this.pool.execute(
      'INSERT INTO app_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)',
      [key, value]
    );
  }

  private mapMenuRow(r: RowDataPacket): MenuItem {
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
      : 'SELECT * FROM menu_items WHERE available = 1 ORDER BY sort_order ASC, id ASC';
    const [rows] = await this.pool.execute<RowDataPacket[]>(sql);
    return rows.map((r) => this.mapMenuRow(r));
  }

  async createMenuItem(item: Omit<MenuItem, 'id'>): Promise<MenuItem> {
    const [res] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO menu_items (name, category, subcategory, description, price_inr, badge, is_jain_available, is_vegan, prep_mins, image_url, available, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        item.name,
        item.category,
        item.subcategory,
        item.description,
        item.priceInr,
        item.badge ?? null,
        item.isJainAvailable ? 1 : 0,
        item.isVegan ? 1 : 0,
        item.prepMins,
        item.imageUrl,
        item.available ? 1 : 0,
        item.sortOrder,
      ]
    );
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM menu_items WHERE id = ?', [res.insertId]);
    return this.mapMenuRow(rows[0]);
  }

  async updateMenuItem(id: number, patch: Partial<Omit<MenuItem, 'id'>>): Promise<MenuItem | null> {
    const [existingRows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM menu_items WHERE id = ?', [id]);
    if (!existingRows[0]) return null;
    const current = this.mapMenuRow(existingRows[0]);
    const next: MenuItem = { ...current, ...patch };
    await this.pool.execute(
      `UPDATE menu_items SET name=?, category=?, subcategory=?, description=?, price_inr=?, badge=?, is_jain_available=?, is_vegan=?, prep_mins=?, image_url=?, available=?, sort_order=? WHERE id=?`,
      [
        next.name,
        next.category,
        next.subcategory,
        next.description,
        next.priceInr,
        next.badge ?? null,
        next.isJainAvailable ? 1 : 0,
        next.isVegan ? 1 : 0,
        next.prepMins,
        next.imageUrl,
        next.available ? 1 : 0,
        next.sortOrder,
        id,
      ]
    );
    return next;
  }

  async deleteMenuItem(id: number): Promise<boolean> {
    const [res] = await this.pool.execute<ResultSetHeader>('DELETE FROM menu_items WHERE id = ?', [id]);
    return res.affectedRows > 0;
  }

  private mapTableRow(r: RowDataPacket): RestaurantTable {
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
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM restaurant_tables ORDER BY table_number ASC');
    return rows.map((r) => this.mapTableRow(r));
  }

  async updateTable(tableNumber: number, patch: Partial<Omit<RestaurantTable, 'tableNumber' | 'updatedAt'>>): Promise<RestaurantTable | null> {
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM restaurant_tables WHERE table_number = ?', [tableNumber]);
    if (!rows[0]) return null;
    const current = this.mapTableRow(rows[0]);
    const next = { ...current, ...patch };
    await this.pool.execute(
      'UPDATE restaurant_tables SET label=?, seats=?, status=?, guest_count=?, waiter_name=? WHERE table_number=?',
      [next.label, next.seats, next.status, next.guestCount, next.waiterName, tableNumber]
    );
    const [updated] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM restaurant_tables WHERE table_number = ?', [tableNumber]);
    return this.mapTableRow(updated[0]);
  }

  private mapOrderRow(r: RowDataPacket): KitchenOrder {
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
      const [rows] = await this.pool.execute<RowDataPacket[]>(
        'SELECT * FROM orders WHERE table_number = ? ORDER BY id DESC',
        [tableNumber]
      );
      return rows.map((r) => this.mapOrderRow(r));
    }
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM orders ORDER BY id DESC LIMIT 200');
    return rows.map((r) => this.mapOrderRow(r));
  }

  async listActiveOrdersForTable(tableNumber: number): Promise<KitchenOrder[]> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT * FROM orders
       WHERE table_number = ? AND status IN ('New', 'Preparing', 'Ready', 'Served')
       ORDER BY id DESC`,
      [tableNumber]
    );
    return rows.map((r) => this.mapOrderRow(r));
  }

  async createOrder(input: { tableNumber: number; items: OrderItem[]; notes: string }): Promise<KitchenOrder> {
    const subtotal = Number(input.items.reduce((acc, i) => acc + i.priceInr * i.quantity, 0).toFixed(2));
    const gstAmount = Number((subtotal * 0.05).toFixed(2));
    const totalAmount = Number((subtotal + gstAmount).toFixed(2));
    const [res] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO orders (table_number, status, subtotal, gst_amount, total_amount, waiter_name, notes, items_json)
       VALUES (?, 'New', ?, ?, ?, NULL, ?, ?)`,
      [input.tableNumber, subtotal, gstAmount, totalAmount, input.notes, JSON.stringify(input.items)]
    );
    await this.pool.execute(
      `UPDATE restaurant_tables SET status = CASE WHEN status = 'Available' OR status = 'Reserved' THEN 'Occupied' ELSE status END WHERE table_number = ?`,
      [input.tableNumber]
    );
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM orders WHERE id = ?', [res.insertId]);
    return this.mapOrderRow(rows[0]);
  }

  async updateOrderStatus(
    id: number,
    patch: { status?: OrderStatus; waiterName?: string | null }
  ): Promise<KitchenOrder | null> {
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM orders WHERE id = ?', [id]);
    if (!rows[0]) return null;
    const current = this.mapOrderRow(rows[0]);
    const nextStatus = patch.status ?? current.status;
    const nextWaiter = patch.waiterName !== undefined ? patch.waiterName : current.waiterName;
    await this.pool.execute('UPDATE orders SET status = ?, waiter_name = ? WHERE id = ?', [nextStatus, nextWaiter, id]);
    if (nextWaiter) {
      await this.pool.execute('UPDATE restaurant_tables SET waiter_name = ? WHERE table_number = ?', [nextWaiter, current.tableNumber]);
    }
    const [updated] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM orders WHERE id = ?', [id]);
    return this.mapOrderRow(updated[0]);
  }

  private mapCallRow(r: RowDataPacket): TableCall {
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
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM table_calls ORDER BY id DESC LIMIT 100');
    return rows.map((r) => this.mapCallRow(r));
  }

  async createCall(tableNumber: number, callType: CallType): Promise<TableCall> {
    const [res] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO table_calls (table_number, call_type, status) VALUES (?, ?, 'Open')`,
      [tableNumber, callType]
    );
    if (callType === 'Bill') {
      await this.pool.execute(`UPDATE restaurant_tables SET status = 'Billing' WHERE table_number = ?`, [tableNumber]);
    }
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM table_calls WHERE id = ?', [res.insertId]);
    return this.mapCallRow(rows[0]);
  }

  async updateCall(id: number, patch: { status: CallStatus; assignedWaiter?: string | null }): Promise<TableCall | null> {
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM table_calls WHERE id = ?', [id]);
    if (!rows[0]) return null;
    const resolvedAt = patch.status === 'Resolved' ? new Date() : null;
    await this.pool.execute(
      'UPDATE table_calls SET status = ?, assigned_waiter = COALESCE(?, assigned_waiter), resolved_at = ? WHERE id = ?',
      [patch.status, patch.assignedWaiter ?? null, resolvedAt, id]
    );
    const [updated] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM table_calls WHERE id = ?', [id]);
    return this.mapCallRow(updated[0]);
  }

  private mapBillRow(r: RowDataPacket): BillRecord {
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
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM bills ORDER BY id DESC LIMIT 200');
    return rows.map((r) => this.mapBillRow(r));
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
    const [orderRows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT * FROM orders WHERE table_number = ? AND status IN ('New', 'Preparing', 'Ready', 'Served') ORDER BY id ASC`,
      [input.tableNumber]
    );
    const activeOrders = orderRows.map((r) => this.mapOrderRow(r));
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

    const [res] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO bills (invoice_number, table_number, order_ids_json, subtotal, discount_amount, parcel_charge, gst_amount, total_amount, payment_status, payment_method, customer_name, customer_phone, cashier_name, items_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      for (const oid of orderIds) {
        await this.pool.execute(`UPDATE orders SET status = 'Paid' WHERE id = ?`, [oid]);
      }
      await this.pool.execute(
        `UPDATE table_calls SET status = 'Resolved', resolved_at = CURRENT_TIMESTAMP WHERE table_number = ? AND status IN ('Open', 'Acknowledged')`,
        [input.tableNumber]
      );
      await this.pool.execute(
        `UPDATE restaurant_tables SET status = 'Available', guest_count = 0, waiter_name = NULL WHERE table_number = ?`,
        [input.tableNumber]
      );
    } else {
      await this.pool.execute(`UPDATE restaurant_tables SET status = 'Billing' WHERE table_number = ?`, [input.tableNumber]);
    }

    if (input.customerName && input.customerName.trim().toLowerCase() !== 'walk-in guest') {
      await this.upsertCustomer({
        name: input.customerName.trim(),
        phone: input.customerPhone.trim(),
        spentDelta: input.paymentStatus === 'Paid' ? totalAmount : 0,
      });
    }

    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM bills WHERE id = ?', [res.insertId]);
    return this.mapBillRow(rows[0]);
  }

  async updateBillStatus(id: number, paymentStatus: PaymentStatus, paymentMethod: PaymentMethod): Promise<BillRecord | null> {
    const [res] = await this.pool.execute<ResultSetHeader>(
      'UPDATE bills SET payment_status = ?, payment_method = ? WHERE id = ?',
      [paymentStatus, paymentMethod, id]
    );
    if (res.affectedRows === 0) return null;
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM bills WHERE id = ?', [id]);
    return this.mapBillRow(rows[0]);
  }

  async listExpenses(): Promise<ExpenseRecord[]> {
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM expenses ORDER BY id DESC LIMIT 200');
    return rows.map((r) => ({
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
    const [res] = await this.pool.execute<ResultSetHeader>(
      'INSERT INTO expenses (title, category, amount, payment_mode, recorded_by, expense_date) VALUES (?, ?, ?, ?, ?, ?)',
      [input.title, input.category, input.amount, input.paymentMode, input.recordedBy, input.expenseDate]
    );
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM expenses WHERE id = ?', [res.insertId]);
    const r = rows[0];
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
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM inventory_items ORDER BY id ASC');
    return rows.map((r) => ({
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
    const [res] = await this.pool.execute<ResultSetHeader>(
      'INSERT INTO inventory_items (name, unit, quantity, min_threshold, cost_per_unit, supplier) VALUES (?, ?, ?, ?, ?, ?)',
      [input.name, input.unit, input.quantity, input.minThreshold, input.costPerUnit, input.supplier]
    );
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM inventory_items WHERE id = ?', [res.insertId]);
    const r = rows[0];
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
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM inventory_items WHERE id = ?', [id]);
    if (!rows[0]) return null;
    const nextThreshold = minThreshold !== undefined ? minThreshold : Number(rows[0].min_threshold);
    await this.pool.execute('UPDATE inventory_items SET quantity = ?, min_threshold = ? WHERE id = ?', [
      Math.max(0, quantity),
      nextThreshold,
      id,
    ]);
    const [updated] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM inventory_items WHERE id = ?', [id]);
    const r = updated[0];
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

  private mapStaffRow(r: RowDataPacket): StaffWithHash {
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
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM staff_members ORDER BY id ASC');
    return rows.map((r) => this.mapStaffRow(r));
  }

  async findStaffById(id: number): Promise<StaffWithHash | null> {
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM staff_members WHERE id = ?', [id]);
    return rows[0] ? this.mapStaffRow(rows[0]) : null;
  }

  async createStaff(input: { name: string; role: StaffRole; phone: string; shift: string; passcode: string }): Promise<StaffMember> {
    const pinHash = hashPasscode(input.passcode);
    const [res] = await this.pool.execute<ResultSetHeader>(
      'INSERT INTO staff_members (name, role, pin_hash, active, phone, shift) VALUES (?, ?, ?, 1, ?, ?)',
      [input.name, input.role, pinHash, input.phone, input.shift]
    );
    const created = await this.findStaffById(res.insertId);
    const { pinHash: _unused, ...rest } = created!;
    return rest;
  }

  async updateStaff(
    id: number,
    patch: { name?: string; role?: StaffRole; active?: boolean; phone?: string; shift?: string; passcode?: string }
  ): Promise<StaffMember | null> {
    const current = await this.findStaffById(id);
    if (!current) return null;
    const nextHash = patch.passcode ? hashPasscode(patch.passcode) : current.pinHash;
    await this.pool.execute(
      'UPDATE staff_members SET name=?, role=?, active=?, phone=?, shift=?, pin_hash=? WHERE id=?',
      [
        patch.name ?? current.name,
        patch.role ?? current.role,
        patch.active !== undefined ? (patch.active ? 1 : 0) : current.active ? 1 : 0,
        patch.phone ?? current.phone,
        patch.shift ?? current.shift,
        nextHash,
        id,
      ]
    );
    const updated = await this.findStaffById(id);
    const { pinHash: _unused, ...rest } = updated!;
    return rest;
  }

  async claimAllUnsetStaffPasscodes(passcode: string): Promise<void> {
    const rows = await this.listStaffWithHashes();
    const hashed = hashPasscode(passcode);
    for (const s of rows) {
      if (!s.pinHash) {
        await this.pool.execute('UPDATE staff_members SET pin_hash = ? WHERE id = ?', [hashed, s.id]);
      }
    }
    await this.setSetting('workspace_claimed', 'true');
  }

  async listCustomers(): Promise<CustomerRecord[]> {
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM customers ORDER BY id DESC');
    return rows.map((r) => ({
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

  async upsertCustomer(input: { name: string; phone: string; email?: string; notes?: string; spentDelta?: number }): Promise<CustomerRecord> {
    const [existingRows] = input.phone
      ? await this.pool.execute<RowDataPacket[]>('SELECT * FROM customers WHERE phone = ? LIMIT 1', [input.phone])
      : await this.pool.execute<RowDataPacket[]>('SELECT * FROM customers WHERE name = ? LIMIT 1', [input.name]);
    const today = new Date().toISOString().slice(0, 10);
    if (existingRows[0]) {
      const existing = existingRows[0];
      const nextVisits = Number(existing.visits) + 1;
      const nextSpent = Number(existing.total_spent) + (input.spentDelta ?? 0);
      await this.pool.execute(
        'UPDATE customers SET name=?, email=COALESCE(NULLIF(?, ""), email), visits=?, total_spent=?, notes=COALESCE(NULLIF(?, ""), notes), last_visit=? WHERE id=?',
        [input.name, input.email ?? '', nextVisits, nextSpent, input.notes ?? '', today, existing.id]
      );
      const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM customers WHERE id = ?', [existing.id]);
      const r = rows[0];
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
    const [res] = await this.pool.execute<ResultSetHeader>(
      'INSERT INTO customers (name, phone, email, visits, total_spent, notes, last_visit) VALUES (?, ?, ?, 1, ?, ?, ?)',
      [input.name, input.phone, input.email ?? '', input.spentDelta ?? 0, input.notes ?? '', today]
    );
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM customers WHERE id = ?', [res.insertId]);
    const r = rows[0];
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
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM reservations ORDER BY id DESC');
    return rows.map((r) => ({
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
    const [res] = await this.pool.execute<ResultSetHeader>(
      'INSERT INTO reservations (customer_name, customer_phone, party_size, table_number, reservation_time, status, notes) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [input.customerName, input.customerPhone, input.partySize, input.tableNumber, input.reservationTime, input.status, input.notes]
    );
    if (input.tableNumber && input.status === 'Confirmed') {
      await this.pool.execute(
        `UPDATE restaurant_tables SET status = CASE WHEN status = 'Available' THEN 'Reserved' ELSE status END WHERE table_number = ?`,
        [input.tableNumber]
      );
    }
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM reservations WHERE id = ?', [res.insertId]);
    const r = rows[0];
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
    const [res] = await this.pool.execute<ResultSetHeader>('UPDATE reservations SET status = ? WHERE id = ?', [status, id]);
    if (res.affectedRows === 0) return null;
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM reservations WHERE id = ?', [id]);
    const r = rows[0];
    if (r.table_number) {
      if (status === 'Seated') {
        await this.pool.execute(`UPDATE restaurant_tables SET status = 'Occupied' WHERE table_number = ?`, [r.table_number]);
      } else if (status === 'Cancelled' || status === 'Completed') {
        await this.pool.execute(`UPDATE restaurant_tables SET status = 'Available' WHERE table_number = ? AND status = 'Reserved'`, [r.table_number]);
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
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM event_inquiries ORDER BY id DESC');
    return rows.map((r) => ({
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
    const [res] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO event_inquiries (event_type, customer_name, customer_phone, customer_email, guest_count, event_date, notes, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'New')`,
      [input.eventType, input.customerName, input.customerPhone, input.customerEmail, input.guestCount, input.eventDate, input.notes]
    );
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM event_inquiries WHERE id = ?', [res.insertId]);
    const r = rows[0];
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
    const [res] = await this.pool.execute<ResultSetHeader>('UPDATE event_inquiries SET status = ? WHERE id = ?', [status, id]);
    if (res.affectedRows === 0) return null;
    const [rows] = await this.pool.execute<RowDataPacket[]>('SELECT * FROM event_inquiries WHERE id = ?', [id]);
    const r = rows[0];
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
      const [evRes] = await this.pool.execute<ResultSetHeader>('DELETE FROM event_inquiries WHERE LOWER(customer_email) = LOWER(?)', [input.email]);
      const [custRes] = await this.pool.execute<ResultSetHeader>('DELETE FROM customers WHERE LOWER(email) = LOWER(?)', [input.email]);
      removedRecords += evRes.affectedRows + custRes.affectedRows;
    }
    if (input.phone) {
      const [evRes] = await this.pool.execute<ResultSetHeader>('DELETE FROM event_inquiries WHERE customer_phone = ?', [input.phone]);
      const [resRes] = await this.pool.execute<ResultSetHeader>('DELETE FROM reservations WHERE customer_phone = ?', [input.phone]);
      const [custRes] = await this.pool.execute<ResultSetHeader>('DELETE FROM customers WHERE phone = ?', [input.phone]);
      removedRecords += evRes.affectedRows + resRes.affectedRows + custRes.affectedRows;
    }
    if (typeof input.tableNumber === 'number') {
      const [callRes] = await this.pool.execute<ResultSetHeader>('DELETE FROM table_calls WHERE table_number = ?', [input.tableNumber]);
      removedRecords += callRes.affectedRows;
    }
    return { removedRecords };
  }
}

class InMemoryDatabaseEngine implements DatabaseEngine {
  mode: 'memory' = 'memory';
  private settings = new Map<string, string>();
  private menu: MenuItem[] = [];
  private tables: RestaurantTable[] = [];
  private orders: KitchenOrder[] = [];
  private calls: TableCall[] = [];
  private bills: BillRecord[] = [];
  private expenses: ExpenseRecord[] = [];
  private inventory: InventoryItem[] = [];
  private staff: StaffWithHash[] = [];
  private customers: CustomerRecord[] = [];
  private reservations: ReservationRecord[] = [];
  private events: EventInquiry[] = [];
  private nextId = 300;

  constructor() {
    this.menu = SEED_MENU_ITEMS.map((item) => ({ ...item }));
    this.settings.set('menu_seed_version', APPROVED_MENU_VERSION);
    this.tables = SEED_TABLES.map((t) => ({ ...t }));
    this.staff = SEED_STAFF_ROSTER.map((s, idx) => ({
      id: idx + 1,
      name: s.name,
      role: s.role,
      pinHash: s.initialPinHash,
      active: true,
      phone: s.phone,
      shift: s.shift,
      createdAt: new Date().toISOString(),
    }));
    this.settings.set('workspace_claimed', 'true');
    this.settings.set('staff_passcodes_version', STAFF_PASSCODES_VERSION);
    this.inventory = SEED_INVENTORY.map((inv, idx) => ({
      ...inv,
      id: idx + 1,
      updatedAt: new Date().toISOString(),
    }));
    this.expenses = SEED_EXPENSES.map((exp, idx) => ({
      ...exp,
      id: idx + 1,
      createdAt: new Date().toISOString(),
    }));
    this.customers = SEED_CUSTOMERS.map((c, idx) => ({
      ...c,
      id: idx + 1,
      createdAt: new Date().toISOString(),
    }));
    this.reservations = SEED_RESERVATIONS.map((r, idx) => ({
      ...r,
      id: idx + 1,
      createdAt: new Date().toISOString(),
    }));
  }

  private genId(): number {
    this.nextId += 1;
    return this.nextId;
  }

  async ping(): Promise<boolean> {
    return true;
  }

  async getSetting(key: string): Promise<string | null> {
    return this.settings.get(key) ?? null;
  }

  async setSetting(key: string, value: string): Promise<void> {
    this.settings.set(key, value);
  }

  async listMenu(includeUnavailable = true): Promise<MenuItem[]> {
    return (includeUnavailable ? this.menu : this.menu.filter((m) => m.available))
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  }

  async createMenuItem(item: Omit<MenuItem, 'id'>): Promise<MenuItem> {
    const created: MenuItem = { ...item, id: this.genId() };
    this.menu.push(created);
    return created;
  }

  async updateMenuItem(id: number, patch: Partial<Omit<MenuItem, 'id'>>): Promise<MenuItem | null> {
    const idx = this.menu.findIndex((m) => m.id === id);
    if (idx === -1) return null;
    this.menu[idx] = { ...this.menu[idx], ...patch };
    return this.menu[idx];
  }

  async deleteMenuItem(id: number): Promise<boolean> {
    const before = this.menu.length;
    this.menu = this.menu.filter((m) => m.id !== id);
    return this.menu.length < before;
  }

  async listTables(): Promise<RestaurantTable[]> {
    return this.tables.slice().sort((a, b) => a.tableNumber - b.tableNumber);
  }

  async updateTable(tableNumber: number, patch: Partial<Omit<RestaurantTable, 'tableNumber' | 'updatedAt'>>): Promise<RestaurantTable | null> {
    const idx = this.tables.findIndex((t) => t.tableNumber === tableNumber);
    if (idx === -1) return null;
    this.tables[idx] = { ...this.tables[idx], ...patch, updatedAt: new Date().toISOString() };
    return this.tables[idx];
  }

  async listOrders(tableNumber?: number): Promise<KitchenOrder[]> {
    const filtered = typeof tableNumber === 'number'
      ? this.orders.filter((o) => o.tableNumber === tableNumber)
      : this.orders;
    return filtered.slice().sort((a, b) => b.id - a.id);
  }

  async listActiveOrdersForTable(tableNumber: number): Promise<KitchenOrder[]> {
    return this.orders
      .filter((o) => o.tableNumber === tableNumber && o.status !== 'Paid' && o.status !== 'Cancelled')
      .slice()
      .sort((a, b) => b.id - a.id);
  }

  async createOrder(input: { tableNumber: number; items: OrderItem[]; notes: string }): Promise<KitchenOrder> {
    const subtotal = Number(input.items.reduce((acc, i) => acc + i.priceInr * i.quantity, 0).toFixed(2));
    const gstAmount = Number((subtotal * 0.05).toFixed(2));
    const totalAmount = Number((subtotal + gstAmount).toFixed(2));
    const now = new Date().toISOString();
    const created: KitchenOrder = {
      id: this.genId(),
      tableNumber: input.tableNumber,
      status: 'New',
      subtotal,
      gstAmount,
      totalAmount,
      waiterName: null,
      notes: input.notes,
      items: input.items,
      createdAt: now,
      updatedAt: now,
    };
    this.orders.unshift(created);
    const table = this.tables.find((t) => t.tableNumber === input.tableNumber);
    if (table && (table.status === 'Available' || table.status === 'Reserved')) {
      table.status = 'Occupied';
      table.updatedAt = now;
    }
    return created;
  }

  async updateOrderStatus(id: number, patch: { status?: OrderStatus; waiterName?: string | null }): Promise<KitchenOrder | null> {
    const order = this.orders.find((o) => o.id === id);
    if (!order) return null;
    if (patch.status) order.status = patch.status;
    if (patch.waiterName !== undefined) order.waiterName = patch.waiterName;
    order.updatedAt = new Date().toISOString();
    if (order.waiterName) {
      const table = this.tables.find((t) => t.tableNumber === order.tableNumber);
      if (table) {
        table.waiterName = order.waiterName;
        table.updatedAt = order.updatedAt;
      }
    }
    return order;
  }

  async listCalls(): Promise<TableCall[]> {
    return this.calls.slice().sort((a, b) => b.id - a.id);
  }

  async createCall(tableNumber: number, callType: CallType): Promise<TableCall> {
    const created: TableCall = {
      id: this.genId(),
      tableNumber,
      callType,
      status: 'Open',
      assignedWaiter: null,
      createdAt: new Date().toISOString(),
      resolvedAt: null,
    };
    this.calls.unshift(created);
    if (callType === 'Bill') {
      const table = this.tables.find((t) => t.tableNumber === tableNumber);
      if (table) {
        table.status = 'Billing';
        table.updatedAt = new Date().toISOString();
      }
    }
    return created;
  }

  async updateCall(id: number, patch: { status: CallStatus; assignedWaiter?: string | null }): Promise<TableCall | null> {
    const call = this.calls.find((c) => c.id === id);
    if (!call) return null;
    call.status = patch.status;
    if (patch.assignedWaiter !== undefined) call.assignedWaiter = patch.assignedWaiter;
    call.resolvedAt = patch.status === 'Resolved' ? new Date().toISOString() : null;
    return call;
  }

  async listBills(): Promise<BillRecord[]> {
    return this.bills.slice().sort((a, b) => b.id - a.id);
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
    const activeOrders = this.orders.filter(
      (o) => o.tableNumber === input.tableNumber && o.status !== 'Paid' && o.status !== 'Cancelled'
    );
    const itemMap = new Map<string, OrderItem>();
    for (const order of activeOrders) {
      for (const item of order.items) {
        const key = `${item.menuItemId}:${item.name}:${item.priceInr}`;
        const prev = itemMap.get(key);
        if (prev) prev.quantity += item.quantity;
        else itemMap.set(key, { ...item });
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

    const created: BillRecord = {
      id: this.genId(),
      invoiceNumber,
      tableNumber: input.tableNumber,
      orderIds,
      subtotal,
      discountAmount,
      parcelCharge,
      gstAmount,
      totalAmount,
      paymentStatus: input.paymentStatus,
      paymentMethod: input.paymentMethod,
      customerName: input.customerName || 'Walk-in Guest',
      customerPhone: input.customerPhone || '',
      cashierName: input.cashierName,
      items,
      createdAt: new Date().toISOString(),
    };
    this.bills.unshift(created);

    if (input.closeTable) {
      for (const o of activeOrders) {
        o.status = 'Paid';
        o.updatedAt = new Date().toISOString();
      }
      for (const c of this.calls) {
        if (c.tableNumber === input.tableNumber && c.status !== 'Resolved') {
          c.status = 'Resolved';
          c.resolvedAt = new Date().toISOString();
        }
      }
      const table = this.tables.find((t) => t.tableNumber === input.tableNumber);
      if (table) {
        table.status = 'Available';
        table.guestCount = 0;
        table.waiterName = null;
        table.updatedAt = new Date().toISOString();
      }
    } else {
      const table = this.tables.find((t) => t.tableNumber === input.tableNumber);
      if (table) {
        table.status = 'Billing';
        table.updatedAt = new Date().toISOString();
      }
    }

    if (input.customerName && input.customerName.trim().toLowerCase() !== 'walk-in guest') {
      await this.upsertCustomer({
        name: input.customerName.trim(),
        phone: input.customerPhone.trim(),
        spentDelta: input.paymentStatus === 'Paid' ? totalAmount : 0,
      });
    }

    return created;
  }

  async updateBillStatus(id: number, paymentStatus: PaymentStatus, paymentMethod: PaymentMethod): Promise<BillRecord | null> {
    const bill = this.bills.find((b) => b.id === id);
    if (!bill) return null;
    bill.paymentStatus = paymentStatus;
    bill.paymentMethod = paymentMethod;
    return bill;
  }

  async listExpenses(): Promise<ExpenseRecord[]> {
    return this.expenses.slice().sort((a, b) => b.id - a.id);
  }

  async createExpense(input: Omit<ExpenseRecord, 'id' | 'createdAt'>): Promise<ExpenseRecord> {
    const created: ExpenseRecord = { ...input, id: this.genId(), createdAt: new Date().toISOString() };
    this.expenses.unshift(created);
    return created;
  }

  async listInventory(): Promise<InventoryItem[]> {
    return this.inventory.slice().sort((a, b) => a.id - b.id);
  }

  async createInventoryItem(input: Omit<InventoryItem, 'id' | 'updatedAt'>): Promise<InventoryItem> {
    const created: InventoryItem = { ...input, id: this.genId(), updatedAt: new Date().toISOString() };
    this.inventory.push(created);
    return created;
  }

  async adjustInventory(id: number, quantity: number, minThreshold?: number): Promise<InventoryItem | null> {
    const item = this.inventory.find((i) => i.id === id);
    if (!item) return null;
    item.quantity = Math.max(0, quantity);
    if (minThreshold !== undefined) item.minThreshold = minThreshold;
    item.updatedAt = new Date().toISOString();
    return item;
  }

  async listStaff(): Promise<StaffMember[]> {
    return this.staff.map(({ pinHash: _unused, ...rest }) => rest);
  }

  async listStaffWithHashes(): Promise<StaffWithHash[]> {
    return this.staff.slice();
  }

  async findStaffById(id: number): Promise<StaffWithHash | null> {
    return this.staff.find((s) => s.id === id) ?? null;
  }

  async createStaff(input: { name: string; role: StaffRole; phone: string; shift: string; passcode: string }): Promise<StaffMember> {
    const created: StaffWithHash = {
      id: this.genId(),
      name: input.name,
      role: input.role,
      pinHash: hashPasscode(input.passcode),
      active: true,
      phone: input.phone,
      shift: input.shift,
      createdAt: new Date().toISOString(),
    };
    this.staff.push(created);
    const { pinHash: _unused, ...rest } = created;
    return rest;
  }

  async updateStaff(
    id: number,
    patch: { name?: string; role?: StaffRole; active?: boolean; phone?: string; shift?: string; passcode?: string }
  ): Promise<StaffMember | null> {
    const member = this.staff.find((s) => s.id === id);
    if (!member) return null;
    if (patch.name !== undefined) member.name = patch.name;
    if (patch.role !== undefined) member.role = patch.role;
    if (patch.active !== undefined) member.active = patch.active;
    if (patch.phone !== undefined) member.phone = patch.phone;
    if (patch.shift !== undefined) member.shift = patch.shift;
    if (patch.passcode) member.pinHash = hashPasscode(patch.passcode);
    const { pinHash: _unused, ...rest } = member;
    return rest;
  }

  async claimAllUnsetStaffPasscodes(passcode: string): Promise<void> {
    const hashed = hashPasscode(passcode);
    for (const member of this.staff) {
      if (!member.pinHash) member.pinHash = hashed;
    }
    this.settings.set('workspace_claimed', 'true');
  }

  async listCustomers(): Promise<CustomerRecord[]> {
    return this.customers.slice().sort((a, b) => b.id - a.id);
  }

  async upsertCustomer(input: { name: string; phone: string; email?: string; notes?: string; spentDelta?: number }): Promise<CustomerRecord> {
    const today = new Date().toISOString().slice(0, 10);
    const existing = input.phone
      ? this.customers.find((c) => c.phone === input.phone)
      : this.customers.find((c) => c.name.toLowerCase() === input.name.toLowerCase());
    if (existing) {
      existing.name = input.name;
      if (input.email) existing.email = input.email;
      if (input.notes) existing.notes = input.notes;
      existing.visits += 1;
      existing.totalSpent += input.spentDelta ?? 0;
      existing.lastVisit = today;
      return existing;
    }
    const created: CustomerRecord = {
      id: this.genId(),
      name: input.name,
      phone: input.phone,
      email: input.email ?? '',
      visits: 1,
      totalSpent: input.spentDelta ?? 0,
      notes: input.notes ?? '',
      lastVisit: today,
      createdAt: new Date().toISOString(),
    };
    this.customers.unshift(created);
    return created;
  }

  async listReservations(): Promise<ReservationRecord[]> {
    return this.reservations.slice().sort((a, b) => b.id - a.id);
  }

  async createReservation(input: Omit<ReservationRecord, 'id' | 'createdAt'>): Promise<ReservationRecord> {
    const created: ReservationRecord = { ...input, id: this.genId(), createdAt: new Date().toISOString() };
    this.reservations.unshift(created);
    if (input.tableNumber && input.status === 'Confirmed') {
      const table = this.tables.find((t) => t.tableNumber === input.tableNumber);
      if (table && table.status === 'Available') table.status = 'Reserved';
    }
    return created;
  }

  async updateReservationStatus(id: number, status: ReservationStatus): Promise<ReservationRecord | null> {
    const res = this.reservations.find((r) => r.id === id);
    if (!res) return null;
    res.status = status;
    if (res.tableNumber) {
      const table = this.tables.find((t) => t.tableNumber === res.tableNumber);
      if (table) {
        if (status === 'Seated') table.status = 'Occupied';
        else if ((status === 'Cancelled' || status === 'Completed') && table.status === 'Reserved') {
          table.status = 'Available';
        }
      }
    }
    return res;
  }

  async listEventInquiries(): Promise<EventInquiry[]> {
    return this.events.slice().sort((a, b) => b.id - a.id);
  }

  async createEventInquiry(input: Omit<EventInquiry, 'id' | 'status' | 'createdAt'>): Promise<EventInquiry> {
    const created: EventInquiry = { ...input, id: this.genId(), status: 'New', createdAt: new Date().toISOString() };
    this.events.unshift(created);
    return created;
  }

  async updateEventInquiryStatus(id: number, status: EventInquiryStatus): Promise<EventInquiry | null> {
    const ev = this.events.find((e) => e.id === id);
    if (!ev) return null;
    ev.status = status;
    return ev;
  }

  async deleteGuestData(input: { tableNumber?: number; email?: string; phone?: string }): Promise<{ removedRecords: number }> {
    let removedRecords = 0;
    if (input.email) {
      const emailLower = input.email.toLowerCase();
      const evBefore = this.events.length;
      this.events = this.events.filter((e) => e.customerEmail.toLowerCase() !== emailLower);
      const custBefore = this.customers.length;
      this.customers = this.customers.filter((c) => c.email.toLowerCase() !== emailLower);
      removedRecords += (evBefore - this.events.length) + (custBefore - this.customers.length);
    }
    if (input.phone) {
      const evBefore = this.events.length;
      this.events = this.events.filter((e) => e.customerPhone !== input.phone);
      const resBefore = this.reservations.length;
      this.reservations = this.reservations.filter((r) => r.customerPhone !== input.phone);
      const custBefore = this.customers.length;
      this.customers = this.customers.filter((c) => c.phone !== input.phone);
      removedRecords += (evBefore - this.events.length) + (resBefore - this.reservations.length) + (custBefore - this.customers.length);
    }
    if (typeof input.tableNumber === 'number') {
      const callBefore = this.calls.length;
      this.calls = this.calls.filter((c) => c.tableNumber !== input.tableNumber);
      removedRecords += callBefore - this.calls.length;
    }
    return { removedRecords };
  }
}

export async function initDatabase(): Promise<DatabaseEngine> {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (databaseUrl) {
    try {
      const pool = mysql.createPool({
        uri: databaseUrl,
        waitForConnections: true,
        connectionLimit: 10,
        enableKeepAlive: true,
      });
      await pool.query('SELECT 1');
      const engine = new MySqlDatabaseEngine(pool);
      await engine.initialize();
      console.log('Connected to MySQL via DATABASE_URL and initialized schema.');
      return engine;
    } catch (err) {
      console.error('MySQL connection failed, falling back to in-memory store:', err instanceof Error ? err.message : err);
    }
  } else {
    console.log('DATABASE_URL not set; running with in-memory preview store.');
  }
  return new InMemoryDatabaseEngine();
}
