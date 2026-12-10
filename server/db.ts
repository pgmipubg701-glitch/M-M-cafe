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
import { createPostgresPool, PostgresDatabaseEngine } from './postgres.ts';

export interface StaffWithHash extends StaffMember {
  pinHash: string;
}

export interface DatabaseEngine {
  mode: 'postgres' | 'memory';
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
    const isPostgres = /^postgres(?:ql)?:\/\//i.test(databaseUrl);
    if (!isPostgres) {
      console.error(
        'Invalid DATABASE_URL scheme: PostgreSQL connection URI (postgres:// or postgresql://) is required. Falling back to in-memory preview store.'
      );
      return new InMemoryDatabaseEngine();
    }
    try {
      const pool = createPostgresPool(databaseUrl);
      await pool.query('SELECT 1');
      const engine = new PostgresDatabaseEngine(pool);
      await engine.initialize();
      console.log('Connected to PostgreSQL via DATABASE_URL and initialized schema.');
      return engine;
    } catch (err) {
      console.error(
        'PostgreSQL connection failed, falling back to in-memory store:',
        err instanceof Error ? err.message : 'Unknown error'
      );
    }
  } else {
    console.log('DATABASE_URL not set; running with in-memory preview store.');
  }
  return new InMemoryDatabaseEngine();
}
