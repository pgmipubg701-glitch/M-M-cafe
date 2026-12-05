import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDatabase } from './server/db.ts';
import { RealtimeHub } from './server/realtime.ts';
import {
  isRoleEnvConfigured,
  signStaffToken,
  verifyEnvBootstrapPasscode,
  verifyEnvRolePasscode,
  verifyPasscode,
  verifyStaffToken,
} from './server/auth.ts';
import type { TokenPayload } from './server/auth.ts';
import type {
  CallStatus,
  CallType,
  EventInquiryStatus,
  MenuCategory,
  OrderItem,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  ReservationStatus,
  StaffRole,
  TableStatus,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface AuthedRequest extends Request {
  staffUser?: TokenPayload;
}

const VALID_ROLES: StaffRole[] = ['Owner', 'Manager', 'Chef', 'Cashier', 'Waiter'];
const VALID_CATEGORIES: MenuCategory[] = ['Food', 'Drinks', 'Desserts'];
const VALID_ORDER_STATUSES: OrderStatus[] = ['New', 'Preparing', 'Ready', 'Served', 'Paid', 'Cancelled'];
const VALID_TABLE_STATUSES: TableStatus[] = ['Available', 'Occupied', 'Billing', 'Reserved'];
const VALID_PAYMENT_METHODS: PaymentMethod[] = ['Cash', 'UPI', 'Card', 'Credit', 'Pending', 'Payment Failed'];
const VALID_PAYMENT_STATUSES: PaymentStatus[] = ['Paid', 'Pending', 'Payment Failed'];

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function parsePositiveInt(val: unknown): number | null {
  const num = Number(val);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

function toDateKey(input?: string | Date | null, tzOffsetMinutes?: number): string {
  const date = input instanceof Date ? input : input ? new Date(input) : new Date();
  if (Number.isNaN(date.getTime())) return '';
  if (typeof tzOffsetMinutes === 'number' && Number.isFinite(tzOffsetMinutes)) {
    const shifted = new Date(date.getTime() - tzOffsetMinutes * 60_000);
    const y = shifted.getUTCFullYear();
    const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
    const d = String(shifted.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const realtime = new RealtimeHub(httpServer);
  const db = await initDatabase();

  app.set('trust proxy', 1);
  app.set('etag', false);
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    if (req.path !== '/live/stream') {
      res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
    next();
  });

  // Public Shared Cache (NEVER used for authenticated/staff or per-table/private data)
  interface CachedJsonEntry<T> {
    data: T;
    json: string;
    etag: string;
    expiresAt: number;
  }

  let publicMenuCache: CachedJsonEntry<Awaited<ReturnType<typeof db.listMenu>>> | null = null;
  let publicTablesCache: CachedJsonEntry<Awaited<ReturnType<typeof db.listTables>>> | null = null;
  const PUBLIC_MENU_TTL_MS = 60_000; // 60 seconds (also invalidated immediately on menu edits)
  const PUBLIC_TABLES_TTL_MS = 3_000; // 3 seconds (also invalidated immediately on floor/order/bill mutations)

  function buildJsonCacheEntry<T>(prefix: string, payloadObj: unknown, data: T, ttlMs: number): CachedJsonEntry<T> {
    const json = JSON.stringify(payloadObj);
    const hash = crypto.createHash('sha256').update(json).digest('hex').slice(0, 16);
    return {
      data,
      json,
      etag: `"${prefix}-${hash}"`,
      expiresAt: Date.now() + ttlMs,
    };
  }

  async function getCachedPublicMenu() {
    if (publicMenuCache && Date.now() < publicMenuCache.expiresAt) {
      return publicMenuCache;
    }
    const items = await db.listMenu(false);
    publicMenuCache = buildJsonCacheEntry('menu', { items }, items, PUBLIC_MENU_TTL_MS);
    return publicMenuCache;
  }

  async function getCachedPublicTables() {
    if (publicTablesCache && Date.now() < publicTablesCache.expiresAt) {
      return publicTablesCache;
    }
    const tables = await db.listTables();
    publicTablesCache = buildJsonCacheEntry('tables', { tables }, tables, PUBLIC_TABLES_TTL_MS);
    return publicTablesCache;
  }

  function invalidatePublicMenuCache() {
    publicMenuCache = null;
  }

  function invalidatePublicTablesCache() {
    publicTablesCache = null;
  }

  function sendCachedPublicJson(
    req: Request,
    res: Response,
    entry: CachedJsonEntry<unknown>,
    cacheControlHeader: string,
    varyHeader?: string
  ) {
    res.removeHeader('Pragma');
    res.removeHeader('Expires');
    res.setHeader('Cache-Control', cacheControlHeader);
    res.setHeader('ETag', entry.etag);
    if (varyHeader) {
      res.setHeader('Vary', varyHeader);
    }
    const ifNoneMatch = req.headers['if-none-match'];
    if (typeof ifNoneMatch === 'string' && ifNoneMatch.split(',').some((tag) => tag.trim() === entry.etag)) {
      res.status(304).end();
      return;
    }
    res.type('application/json').send(entry.json);
  }

  // Auth extraction middleware
  function extractStaffUser(req: AuthedRequest): TokenPayload | null {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice(7).trim();
    if (!token) return null;
    return verifyStaffToken(token);
  }

  function requireRole(allowedRoles: StaffRole[]) {
    return (req: AuthedRequest, res: Response, next: NextFunction) => {
      const user = extractStaffUser(req);
      if (!user) {
        res.status(401).json({ error: 'Staff sign-in required.' });
        return;
      }
      if (!allowedRoles.includes(user.role)) {
        res.status(403).json({ error: `Access restricted to: ${allowedRoles.join(', ')}.` });
        return;
      }
      req.staffUser = user;
      next();
    };
  }

  // Keep-Alive Ping (for UptimeRobot — no database calls)
  app.get('/api/ping', (_req: Request, res: Response) => {
    res.json({ status: 'ok', message: 'Server is awake' });
  });

  // Health Check
  app.get('/api/health', async (_req: Request, res: Response) => {
    try {
      const ok = await db.ping();
      res.json({
        ok,
        service: 'M&M Restro Cafe RMS',
        database: db.mode,
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(500).json({ ok: false, database: db.mode });
    }
  });

  // Live SSE Event Stream (WebSocket /ws fallback)
  app.get('/api/live/stream', (req: Request, res: Response) => {
    realtime.registerSseClient(req, res);
  });

  // Public Menu & Tables
  app.get('/api/menu', async (req: AuthedRequest, res: Response) => {
    const staff = extractStaffUser(req);
    const includeUnavailable = Boolean(staff && req.query.all === '1');
    if (includeUnavailable) {
      res.setHeader('Vary', 'Authorization');
      res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate, proxy-revalidate');
      const items = await db.listMenu(true);
      res.json({ items });
      return;
    }

    const cached = await getCachedPublicMenu();
    sendCachedPublicJson(
      req,
      res,
      cached,
      'public, max-age=60, s-maxage=300, stale-while-revalidate=600',
      'Authorization'
    );
  });

  app.get('/api/tables', async (req: Request, res: Response) => {
    const cached = await getCachedPublicTables();
    sendCachedPublicJson(
      req,
      res,
      cached,
      'public, max-age=3, s-maxage=5, stale-while-revalidate=10'
    );
  });

  app.get('/api/orders/table/:tableNumber', async (req: Request, res: Response) => {
    const tableNumber = parsePositiveInt(req.params.tableNumber);
    if (!tableNumber || tableNumber > 12) {
      res.status(400).json({ error: 'Table number must be between 1 and 12.' });
      return;
    }
    const activeOrders = await db.listActiveOrdersForTable(tableNumber);
    res.json({ orders: activeOrders });
  });

  // Public Customer Order Placement (No phone required — walk-in grouped by table number)
  app.post('/api/orders', async (req: Request, res: Response) => {
    const { tableNumber, items, notes, privacyAccepted } = req.body ?? {};
    const parsedTable = parsePositiveInt(tableNumber);
    if (!parsedTable || parsedTable < 1 || parsedTable > 12) {
      res.status(400).json({ error: 'Please select a valid table (1–12).' });
      return;
    }
    if (!privacyAccepted) {
      res.status(400).json({ error: 'Please accept the Privacy Policy and Terms of Service.' });
      return;
    }
    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Your tray is empty.' });
      return;
    }

    const cachedMenu = await getCachedPublicMenu();
    const menuItems = cachedMenu.data;
    const menuMap = new Map(menuItems.map((m) => [m.id, m]));
    const validatedItems: OrderItem[] = [];

    for (const raw of items) {
      const menuId = parsePositiveInt(raw?.menuItemId);
      const qty = parsePositiveInt(raw?.quantity);
      if (!menuId || !qty || qty > 50) {
        res.status(400).json({ error: 'Invalid item quantity in tray.' });
        return;
      }
      const found = menuMap.get(menuId);
      if (!found) {
        res.status(400).json({ error: 'One or more dishes are currently unavailable.' });
        return;
      }
      validatedItems.push({
        menuItemId: found.id,
        name: found.name,
        category: found.category,
        priceInr: found.priceInr,
        quantity: qty,
        notes: typeof raw?.notes === 'string' ? raw.notes.slice(0, 120) : undefined,
      });
    }

    const created = await db.createOrder({
      tableNumber: parsedTable,
      items: validatedItems,
      notes: typeof notes === 'string' ? notes.trim().slice(0, 300) : '',
    });
    invalidatePublicTablesCache();
    realtime.broadcast({
      type: 'order:created',
      tableNumber: parsedTable,
      payload: { order: created },
    });
    res.status(201).json({ order: created });
  });

  // Public Table Calls (Call Waiter / Request Bill)
  app.post('/api/calls', async (req: Request, res: Response) => {
    const { tableNumber, callType } = req.body ?? {};
    const parsedTable = parsePositiveInt(tableNumber);
    if (!parsedTable || parsedTable < 1 || parsedTable > 12) {
      res.status(400).json({ error: 'Please select Table 1–12.' });
      return;
    }
    if (callType !== 'Waiter' && callType !== 'Bill') {
      res.status(400).json({ error: 'Call type must be Waiter or Bill.' });
      return;
    }
    const call = await db.createCall(parsedTable, callType as CallType);
    invalidatePublicTablesCache();
    realtime.broadcast({
      type: 'call:created',
      tableNumber: parsedTable,
      payload: { call },
    });
    res.status(201).json({ call });
  });

  // Public Event Inquiry Submission
  app.post('/api/events', async (req: Request, res: Response) => {
    const { eventType, customerName, customerPhone, customerEmail, guestCount, eventDate, notes } = req.body ?? {};
    if (typeof eventType !== 'string' || !eventType.trim()) {
      res.status(400).json({ error: 'Event type is required.' });
      return;
    }
    if (typeof customerName !== 'string' || customerName.trim().length < 2) {
      res.status(400).json({ error: 'Please enter your name.' });
      return;
    }
    const guests = parsePositiveInt(guestCount) ?? 12;
    const inquiry = await db.createEventInquiry({
      eventType: eventType.trim().slice(0, 100),
      customerName: customerName.trim().slice(0, 120),
      customerPhone: typeof customerPhone === 'string' ? customerPhone.trim().slice(0, 40) : '',
      customerEmail: typeof customerEmail === 'string' ? customerEmail.trim().slice(0, 120) : '',
      guestCount: Math.min(500, guests),
      eventDate: typeof eventDate === 'string' ? eventDate.trim().slice(0, 30) : '',
      notes: typeof notes === 'string' ? notes.trim().slice(0, 400) : '',
    });
    realtime.broadcast({ type: 'event:updated', payload: { inquiry } });
    res.status(201).json({ inquiry });
  });

  // Public Privacy Data Deletion
  app.post('/api/privacy/delete-data', async (req: Request, res: Response) => {
    const { tableNumber, email, phone } = req.body ?? {};
    const parsedTable = tableNumber ? parsePositiveInt(tableNumber) ?? undefined : undefined;
    const cleanEmail = typeof email === 'string' && email.trim() ? email.trim() : undefined;
    const cleanPhone = typeof phone === 'string' && phone.trim() ? phone.trim() : undefined;
    if (!parsedTable && !cleanEmail && !cleanPhone) {
      res.status(400).json({ error: 'Provide a table number, email, or phone number to clear.' });
      return;
    }
    const result = await db.deleteGuestData({
      tableNumber: parsedTable,
      email: cleanEmail,
      phone: cleanPhone,
    });
    invalidatePublicTablesCache();
    realtime.broadcast({ type: 'data:deleted', tableNumber: parsedTable });
    res.json({ ok: true, removedRecords: result.removedRecords });
  });

  // Staff Auth Status & First-Run Claim
  app.get('/api/staff/auth/status', async (_req: Request, res: Response) => {
    const envConfigured = Boolean(process.env.STAFF_BOOTSTRAP_PASSCODE?.trim());
    const staffRows = await db.listStaffWithHashes();
    const claimedFlag = await db.getSetting('workspace_claimed');
    const anyHashPresent = staffRows.some((s) => Boolean(s.pinHash));
    const claimed = envConfigured || claimedFlag === 'true' || anyHashPresent;
    const roster = staffRows
      .filter((s) => s.active)
      .map((s) => ({
        id: s.id,
        name: s.name,
        role: s.role,
        hasPasscode: Boolean(s.pinHash) || isRoleEnvConfigured(s.role) || envConfigured,
      }));
    res.json({ claimed, envConfigured, roster });
  });

  app.post('/api/staff/auth/claim', async (req: Request, res: Response) => {
    const envConfigured = Boolean(process.env.STAFF_BOOTSTRAP_PASSCODE?.trim());
    const staffRows = await db.listStaffWithHashes();
    const claimedFlag = await db.getSetting('workspace_claimed');
    const anyHashPresent = staffRows.some((s) => Boolean(s.pinHash));
    if (envConfigured || claimedFlag === 'true' || anyHashPresent) {
      res.status(403).json({ error: 'Workspace passcode has already been configured.' });
      return;
    }
    const { passcode, staffId } = req.body ?? {};
    if (typeof passcode !== 'string' || passcode.trim().length < 4 || passcode.trim().length > 64) {
      res.status(400).json({ error: 'Passcode must be between 4 and 64 characters.' });
      return;
    }
    await db.claimAllUnsetStaffPasscodes(passcode.trim());
    const targetStaff =
      (staffId ? await db.findStaffById(Number(staffId)) : null) ??
      staffRows.find((s) => s.role === 'Owner') ??
      staffRows[0];

    if (!targetStaff) {
      res.status(400).json({ error: 'No staff account available.' });
      return;
    }
    const token = signStaffToken({
      staffId: targetStaff.id,
      name: targetStaff.name,
      role: targetStaff.role,
    });
    res.json({
      token,
      user: { id: targetStaff.id, name: targetStaff.name, role: targetStaff.role },
    });
  });

  app.post('/api/staff/auth/login', async (req: Request, res: Response) => {
    const { staffId, passcode } = req.body ?? {};
    const parsedId = parsePositiveInt(staffId);
    if (!parsedId || typeof passcode !== 'string' || !passcode.trim()) {
      res.status(400).json({ error: 'Select a staff member and enter your passcode.' });
      return;
    }
    const member = await db.findStaffById(parsedId);
    if (!member || !member.active) {
      res.status(401).json({ error: 'Staff account is inactive or not found.' });
      return;
    }

    const cleanPass = passcode.trim();
    const roleEnvConfigured = isRoleEnvConfigured(member.role);
    const roleEnvMatches = verifyEnvRolePasscode(member.role, cleanPass);
    const bootstrapMatches = verifyEnvBootstrapPasscode(cleanPass);
    const hashMatches = !roleEnvConfigured && member.pinHash ? verifyPasscode(cleanPass, member.pinHash) : false;

    if (!roleEnvMatches && !bootstrapMatches && !hashMatches) {
      res.status(401).json({ error: 'Invalid passcode for selected staff member.' });
      return;
    }

    const token = signStaffToken({
      staffId: member.id,
      name: member.name,
      role: member.role,
    });
    res.json({
      token,
      user: { id: member.id, name: member.name, role: member.role },
    });
  });

  app.get('/api/staff/auth/me', requireRole(VALID_ROLES), (req: AuthedRequest, res: Response) => {
    res.json({
      user: {
        id: req.staffUser!.staffId,
        name: req.staffUser!.name,
        role: req.staffUser!.role,
      },
    });
  });

  // Chef / KDS Endpoints
  app.get(
    '/api/kds/orders',
    requireRole(['Chef', 'Waiter', 'Cashier', 'Manager', 'Owner']),
    async (_req: AuthedRequest, res: Response) => {
      const orders = await db.listOrders();
      res.json({ orders });
    }
  );

  app.patch(
    '/api/kds/orders/:id',
    requireRole(['Chef', 'Waiter', 'Manager', 'Owner']),
    async (req: AuthedRequest, res: Response) => {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid order id.' });
        return;
      }
      const { status, waiterName } = req.body ?? {};
      if (status !== undefined && !VALID_ORDER_STATUSES.includes(status)) {
        res.status(400).json({ error: 'Invalid order status.' });
        return;
      }
      const updated = await db.updateOrderStatus(id, {
        status,
        waiterName: waiterName !== undefined ? (waiterName ? String(waiterName).slice(0, 100) : null) : undefined,
      });
      if (!updated) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      realtime.broadcast({
        type: 'order:updated',
        tableNumber: updated.tableNumber,
        payload: { order: updated },
      });
      res.json({ order: updated });
    }
  );

  app.get(
    '/api/waiter/roster',
    requireRole(['Chef', 'Waiter', 'Cashier', 'Manager', 'Owner']),
    async (_req: AuthedRequest, res: Response) => {
      const staff = await db.listStaff();
      const waiters = staff.filter((s) => s.active && (s.role === 'Waiter' || s.role === 'Manager'));
      res.json({ waiters });
    }
  );

  // Waiter Table Calls & Floor Actions
  app.get(
    '/api/waiter/calls',
    requireRole(['Waiter', 'Cashier', 'Manager', 'Owner']),
    async (_req: AuthedRequest, res: Response) => {
      const calls = await db.listCalls();
      res.json({ calls });
    }
  );

  app.patch(
    '/api/waiter/calls/:id',
    requireRole(['Waiter', 'Cashier', 'Manager', 'Owner']),
    async (req: AuthedRequest, res: Response) => {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid call id.' });
        return;
      }
      const { status, assignedWaiter } = req.body ?? {};
      if (status !== 'Open' && status !== 'Acknowledged' && status !== 'Resolved') {
        res.status(400).json({ error: 'Invalid call status.' });
        return;
      }
      const updated = await db.updateCall(id, {
        status: status as CallStatus,
        assignedWaiter: assignedWaiter ?? req.staffUser?.name ?? null,
      });
      if (!updated) {
        res.status(404).json({ error: 'Call not found.' });
        return;
      }
      realtime.broadcast({
        type: 'call:updated',
        tableNumber: updated.tableNumber,
        payload: { call: updated },
      });
      res.json({ call: updated });
    }
  );

  app.patch(
    '/api/tables/:tableNumber',
    requireRole(['Waiter', 'Cashier', 'Manager', 'Owner']),
    async (req: AuthedRequest, res: Response) => {
      const tableNumber = parsePositiveInt(req.params.tableNumber);
      if (!tableNumber || tableNumber > 12) {
        res.status(400).json({ error: 'Invalid table number.' });
        return;
      }
      const { status, guestCount, waiterName } = req.body ?? {};
      if (status !== undefined && !VALID_TABLE_STATUSES.includes(status)) {
        res.status(400).json({ error: 'Invalid table status.' });
        return;
      }
      const updated = await db.updateTable(tableNumber, {
        status,
        guestCount: typeof guestCount === 'number' ? Math.max(0, Math.min(20, guestCount)) : undefined,
        waiterName: waiterName !== undefined ? (waiterName ? String(waiterName).slice(0, 100) : null) : undefined,
      });
      if (!updated) {
        res.status(404).json({ error: 'Table not found.' });
        return;
      }
      invalidatePublicTablesCache();
      realtime.broadcast({
        type: 'table:updated',
        tableNumber,
        payload: { table: updated },
      });
      res.json({ table: updated });
    }
  );

  // Cashier Billing & GST Invoices
  app.get(
    '/api/cashier/bills',
    requireRole(['Cashier', 'Waiter', 'Manager', 'Owner']),
    async (_req: AuthedRequest, res: Response) => {
      const bills = await db.listBills();
      res.json({ bills });
    }
  );

  app.post(
    '/api/cashier/bills',
    requireRole(['Cashier', 'Manager', 'Owner']),
    async (req: AuthedRequest, res: Response) => {
      const {
        tableNumber,
        discountAmount,
        parcelCharge,
        paymentMethod,
        customerName,
        customerPhone,
        closeTable,
      } = req.body ?? {};
      const parsedTable = parsePositiveInt(tableNumber);
      if (!parsedTable || parsedTable > 12) {
        res.status(400).json({ error: 'Select Table 1–12.' });
        return;
      }
      if (!VALID_PAYMENT_METHODS.includes(paymentMethod)) {
        res.status(400).json({ error: 'Invalid payment method.' });
        return;
      }
      let paymentStatus: PaymentStatus = 'Paid';
      if (paymentMethod === 'Pending' || paymentMethod === 'Credit') {
        paymentStatus = 'Pending';
      } else if (paymentMethod === 'Payment Failed') {
        paymentStatus = 'Payment Failed';
      }

      const ordersForTable = await db.listActiveOrdersForTable(parsedTable);
      if (ordersForTable.length === 0) {
        res.status(400).json({ error: `Table ${parsedTable} has no open orders to bill.` });
        return;
      }

      const bill = await db.createBill({
        tableNumber: parsedTable,
        discountAmount: Math.max(0, Number(discountAmount) || 0),
        parcelCharge: Math.max(0, Number(parcelCharge) || 0),
        paymentMethod,
        paymentStatus,
        customerName: typeof customerName === 'string' ? customerName.trim().slice(0, 120) : 'Walk-in Guest',
        customerPhone: typeof customerPhone === 'string' ? customerPhone.trim().slice(0, 40) : '',
        cashierName: req.staffUser!.name,
        closeTable: Boolean(closeTable),
      });
      invalidatePublicTablesCache();
      realtime.broadcast({
        type: 'bill:created',
        tableNumber: parsedTable,
        payload: { bill },
      });
      res.status(201).json({ bill });
    }
  );

  app.patch(
    '/api/cashier/bills/:id',
    requireRole(['Cashier', 'Manager', 'Owner']),
    async (req: AuthedRequest, res: Response) => {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid bill id.' });
        return;
      }
      const { paymentStatus, paymentMethod } = req.body ?? {};
      if (!VALID_PAYMENT_STATUSES.includes(paymentStatus) || !VALID_PAYMENT_METHODS.includes(paymentMethod)) {
        res.status(400).json({ error: 'Invalid payment status or method.' });
        return;
      }
      const updated = await db.updateBillStatus(id, paymentStatus, paymentMethod);
      if (!updated) {
        res.status(404).json({ error: 'Bill not found.' });
        return;
      }
      realtime.broadcast({
        type: 'bill:updated',
        tableNumber: updated.tableNumber,
        payload: { bill: updated },
      });
      res.json({ bill: updated });
    }
  );

  // Menu Management (Chef can toggle availability; Manager & Owner can create/edit/delete)
  const VALID_BADGES = ['Hot Sale', 'Must Try', 'Seasonal'];

  app.post('/api/menu', requireRole(['Manager', 'Owner']), async (req: AuthedRequest, res: Response) => {
    const { name, category, subcategory, description, priceInr, badge, isJainAvailable, isVegan, prepMins, imageUrl } =
      req.body ?? {};
    if (typeof name !== 'string' || !name.trim() || !VALID_CATEGORIES.includes(category)) {
      res.status(400).json({ error: 'Valid dish name and category are required.' });
      return;
    }
    const price = Number(priceInr);
    if (!Number.isFinite(price) || price <= 0) {
      res.status(400).json({ error: 'Price must be positive.' });
      return;
    }
    const created = await db.createMenuItem({
      name: name.trim().slice(0, 140),
      category,
      subcategory: typeof subcategory === 'string' && subcategory.trim() ? subcategory.trim().slice(0, 60) : 'Specials',
      description: typeof description === 'string' ? description.trim().slice(0, 400) : '',
      priceInr: Number(price.toFixed(2)),
      badge: VALID_BADGES.includes(badge) ? badge : null,
      isJainAvailable: Boolean(isJainAvailable),
      isVegan: Boolean(isVegan),
      prepMins: parsePositiveInt(prepMins) ?? 15,
      imageUrl: typeof imageUrl === 'string' && imageUrl.startsWith('/') ? imageUrl : null,
      available: true,
      sortOrder: 300,
    });
    invalidatePublicMenuCache();
    realtime.broadcast({ type: 'menu:updated', payload: { item: created } });
    res.status(201).json({ item: created });
  });

  app.patch(
    '/api/menu/:id',
    requireRole(['Chef', 'Manager', 'Owner']),
    async (req: AuthedRequest, res: Response) => {
      const id = parsePositiveInt(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'Invalid menu item id.' });
        return;
      }
      const role = req.staffUser!.role;
      const body = req.body ?? {};
      if (role === 'Chef') {
        if (typeof body.available !== 'boolean') {
          res.status(403).json({ error: 'Chefs can only toggle dish availability.' });
          return;
        }
        const updated = await db.updateMenuItem(id, { available: body.available });
        if (!updated) {
          res.status(404).json({ error: 'Dish not found.' });
          return;
        }
        invalidatePublicMenuCache();
        realtime.broadcast({ type: 'menu:updated', payload: { item: updated } });
        res.json({ item: updated });
        return;
      }

      const patch: Record<string, unknown> = {};
      if (typeof body.name === 'string' && body.name.trim()) patch.name = body.name.trim().slice(0, 140);
      if (VALID_CATEGORIES.includes(body.category)) patch.category = body.category;
      if (typeof body.subcategory === 'string' && body.subcategory.trim()) patch.subcategory = body.subcategory.trim().slice(0, 60);
      if (typeof body.description === 'string') patch.description = body.description.trim().slice(0, 400);
      if (body.priceInr !== undefined && Number(body.priceInr) > 0) patch.priceInr = Number(Number(body.priceInr).toFixed(2));
      if (body.badge !== undefined) patch.badge = VALID_BADGES.includes(body.badge) ? body.badge : null;
      if (typeof body.isJainAvailable === 'boolean') patch.isJainAvailable = body.isJainAvailable;
      if (typeof body.isVegan === 'boolean') patch.isVegan = body.isVegan;
      if (body.prepMins !== undefined && parsePositiveInt(body.prepMins)) patch.prepMins = parsePositiveInt(body.prepMins);
      if (typeof body.available === 'boolean') patch.available = body.available;

      const updated = await db.updateMenuItem(id, patch);
      if (!updated) {
        res.status(404).json({ error: 'Dish not found.' });
        return;
      }
      invalidatePublicMenuCache();
      realtime.broadcast({ type: 'menu:updated', payload: { item: updated } });
      res.json({ item: updated });
    }
  );

  app.delete('/api/menu/:id', requireRole(['Manager', 'Owner']), async (req: AuthedRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid menu item id.' });
      return;
    }
    const deleted = await db.deleteMenuItem(id);
    if (!deleted) {
      res.status(404).json({ error: 'Dish not found.' });
      return;
    }
    invalidatePublicMenuCache();
    realtime.broadcast({ type: 'menu:updated', payload: { itemId: id } });
    res.json({ ok: true });
  });

  // Manager & Owner Overview & Operations
  app.get('/api/admin/overview', requireRole(['Manager', 'Owner']), async (req: AuthedRequest, res: Response) => {
    const rawTz = typeof req.query.tzOffset === 'string' ? Number(req.query.tzOffset) : undefined;
    const tzOffsetMinutes =
      rawTz !== undefined && Number.isInteger(rawTz) && rawTz >= -840 && rawTz <= 840 ? rawTz : undefined;
    const requestedDate = typeof req.query.date === 'string' && DATE_KEY_RE.test(req.query.date) ? req.query.date : '';
    const currentDate = requestedDate || toDateKey(new Date(), tzOffsetMinutes);

    const [tables, orders, bills, calls, expenses, inventory, staff, customers, reservations, events, menu] =
      await Promise.all([
        db.listTables(),
        db.listOrders(),
        db.listBills(),
        db.listCalls(),
        db.listExpenses(),
        db.listInventory(),
        db.listStaff(),
        db.listCustomers(),
        db.listReservations(),
        db.listEventInquiries(),
        db.listMenu(true),
      ]);

    const todayOrders = orders.filter((o) => toDateKey(o.createdAt, tzOffsetMinutes) === currentDate);
    const historyOrders = orders.filter((o) => toDateKey(o.createdAt, tzOffsetMinutes) !== currentDate);
    const todayBills = bills.filter((b) => toDateKey(b.createdAt, tzOffsetMinutes) === currentDate);
    const historyBills = bills.filter((b) => toDateKey(b.createdAt, tzOffsetMinutes) !== currentDate);

    const todayPaidBills = todayBills.filter((b) => b.paymentStatus === 'Paid');
    const todayPendingBills = todayBills.filter((b) => b.paymentStatus !== 'Paid');
    const todayActiveOrders = todayOrders.filter((o) => o.status !== 'Paid' && o.status !== 'Cancelled');

    const todaySales = todayPaidBills.reduce((acc, b) => acc + b.totalAmount, 0);
    const todayCashSales = todayPaidBills
      .filter((b) => b.paymentMethod === 'Cash')
      .reduce((acc, b) => acc + b.totalAmount, 0);
    const todayOnlineSales = todayPaidBills
      .filter((b) => b.paymentMethod === 'UPI' || b.paymentMethod === 'Card')
      .reduce((acc, b) => acc + b.totalAmount, 0);
    const todayCreditSales = todayBills
      .filter((b) => b.paymentMethod === 'Credit' || b.paymentStatus === 'Pending')
      .reduce((acc, b) => acc + b.totalAmount, 0);
    const todayExpenses = expenses
      .filter((e) => (DATE_KEY_RE.test(e.expenseDate) ? e.expenseDate : toDateKey(e.createdAt, tzOffsetMinutes)) === currentDate)
      .reduce((acc, e) => acc + e.amount, 0);

    const paidBills = bills.filter((b) => b.paymentStatus === 'Paid');
    const totalSales = paidBills.reduce((acc, b) => acc + b.totalAmount, 0);
    const totalExpenses = expenses.reduce((acc, e) => acc + e.amount, 0);
    const cashSales = paidBills.filter((b) => b.paymentMethod === 'Cash').reduce((acc, b) => acc + b.totalAmount, 0);
    const onlineSales = paidBills
      .filter((b) => b.paymentMethod === 'UPI' || b.paymentMethod === 'Card')
      .reduce((acc, b) => acc + b.totalAmount, 0);
    const creditSales = bills
      .filter((b) => b.paymentMethod === 'Credit' || b.paymentStatus === 'Pending')
      .reduce((acc, b) => acc + b.totalAmount, 0);
    const openTablesCount = tables.filter((t) => t.status === 'Occupied' || t.status === 'Billing').length;
    const lowStockAlerts = inventory.filter((i) => i.quantity <= i.minThreshold);

    res.json({
      currentDate,
      metrics: {
        totalSales: Number(totalSales.toFixed(2)),
        todaySales: Number(todaySales.toFixed(2)),
        todayOrdersCount: todayOrders.length,
        todayExpenses: Number(todayExpenses.toFixed(2)),
        todayNetProfit: Number((todaySales - todayExpenses).toFixed(2)),
        totalExpenses: Number(totalExpenses.toFixed(2)),
        netProfit: Number((totalSales - totalExpenses).toFixed(2)),
        billsToday: todayBills.length,
        activeOrdersCount: todayActiveOrders.length,
        pendingBillsCount: todayPendingBills.length,
        openTablesCount,
        lowStockCount: lowStockAlerts.length,
        cashSales: Number(cashSales.toFixed(2)),
        onlineSales: Number(onlineSales.toFixed(2)),
        creditSales: Number(creditSales.toFixed(2)),
        todayCashSales: Number(todayCashSales.toFixed(2)),
        todayOnlineSales: Number(todayOnlineSales.toFixed(2)),
        todayCreditSales: Number(todayCreditSales.toFixed(2)),
      },
      tables,
      orders,
      todayOrders,
      historyOrders,
      bills,
      todayBills,
      historyBills,
      calls,
      expenses,
      inventory,
      staff,
      customers,
      reservations,
      events,
      menu,
      syncedAt: new Date().toISOString(),
    });
  });

  app.post('/api/admin/expenses', requireRole(['Manager', 'Owner']), async (req: AuthedRequest, res: Response) => {
    const { title, category, amount, paymentMode, expenseDate } = req.body ?? {};
    const numAmount = Number(amount);
    if (typeof title !== 'string' || !title.trim() || !Number.isFinite(numAmount) || numAmount <= 0) {
      res.status(400).json({ error: 'Valid expense title and amount are required.' });
      return;
    }
    const expense = await db.createExpense({
      title: title.trim().slice(0, 180),
      category: typeof category === 'string' && category.trim() ? category.trim().slice(0, 60) : 'Operations',
      amount: Number(numAmount.toFixed(2)),
      paymentMode: typeof paymentMode === 'string' && paymentMode.trim() ? paymentMode.trim().slice(0, 40) : 'Cash',
      recordedBy: req.staffUser!.name,
      expenseDate: typeof expenseDate === 'string' && expenseDate ? expenseDate.slice(0, 20) : new Date().toISOString().slice(0, 10),
    });
    realtime.broadcast({ type: 'expense:created', payload: { expense } });
    res.status(201).json({ expense });
  });

  app.post('/api/admin/inventory', requireRole(['Manager', 'Owner']), async (req: AuthedRequest, res: Response) => {
    const { name, unit, quantity, minThreshold, costPerUnit, supplier } = req.body ?? {};
    if (typeof name !== 'string' || !name.trim() || typeof unit !== 'string' || !unit.trim()) {
      res.status(400).json({ error: 'Ingredient name and unit are required.' });
      return;
    }
    const item = await db.createInventoryItem({
      name: name.trim().slice(0, 140),
      unit: unit.trim().slice(0, 20),
      quantity: Math.max(0, Number(quantity) || 0),
      minThreshold: Math.max(0, Number(minThreshold) || 1),
      costPerUnit: Math.max(0, Number(costPerUnit) || 0),
      supplier: typeof supplier === 'string' ? supplier.trim().slice(0, 120) : 'Local Vendor',
    });
    realtime.broadcast({ type: 'inventory:updated', payload: { item } });
    res.status(201).json({ item });
  });

  app.patch('/api/admin/inventory/:id', requireRole(['Manager', 'Owner']), async (req: AuthedRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid inventory id.' });
      return;
    }
    const { quantity, minThreshold } = req.body ?? {};
    const numQty = Number(quantity);
    if (!Number.isFinite(numQty) || numQty < 0) {
      res.status(400).json({ error: 'Quantity must be zero or greater.' });
      return;
    }
    const updated = await db.adjustInventory(
      id,
      Number(numQty.toFixed(2)),
      minThreshold !== undefined ? Math.max(0, Number(minThreshold)) : undefined
    );
    if (!updated) {
      res.status(404).json({ error: 'Inventory item not found.' });
      return;
    }
    realtime.broadcast({ type: 'inventory:updated', payload: { item: updated } });
    res.json({ item: updated });
  });

  app.post('/api/admin/staff', requireRole(['Manager', 'Owner']), async (req: AuthedRequest, res: Response) => {
    const { name, role, phone, shift, passcode } = req.body ?? {};
    if (typeof name !== 'string' || name.trim().length < 2 || !VALID_ROLES.includes(role)) {
      res.status(400).json({ error: 'Valid staff name and role are required.' });
      return;
    }
    if (role === 'Owner' && req.staffUser!.role !== 'Owner') {
      res.status(403).json({ error: 'Only an Owner can create another Owner account.' });
      return;
    }
    if (typeof passcode !== 'string' || passcode.trim().length < 4) {
      res.status(400).json({ error: 'Staff passcode must be at least 4 characters.' });
      return;
    }
    const created = await db.createStaff({
      name: name.trim().slice(0, 100),
      role,
      phone: typeof phone === 'string' ? phone.trim().slice(0, 40) : '',
      shift: typeof shift === 'string' && shift.trim() ? shift.trim().slice(0, 60) : 'General',
      passcode: passcode.trim(),
    });
    realtime.broadcast({ type: 'staff:updated' });
    res.status(201).json({ member: created });
  });

  app.patch('/api/admin/staff/:id', requireRole(['Manager', 'Owner']), async (req: AuthedRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid staff id.' });
      return;
    }
    const existing = await db.findStaffById(id);
    if (!existing) {
      res.status(404).json({ error: 'Staff member not found.' });
      return;
    }
    const { name, role, active, phone, shift, passcode } = req.body ?? {};
    if (role !== undefined && !VALID_ROLES.includes(role)) {
      res.status(400).json({ error: 'Invalid role.' });
      return;
    }
    if ((existing.role === 'Owner' || role === 'Owner') && req.staffUser!.role !== 'Owner') {
      res.status(403).json({ error: 'Only an Owner can modify an Owner account.' });
      return;
    }
    if (passcode !== undefined && (typeof passcode !== 'string' || passcode.trim().length < 4)) {
      res.status(400).json({ error: 'Passcode must be at least 4 characters.' });
      return;
    }
    const updated = await db.updateStaff(id, {
      name: typeof name === 'string' && name.trim() ? name.trim().slice(0, 100) : undefined,
      role,
      active: typeof active === 'boolean' ? active : undefined,
      phone: typeof phone === 'string' ? phone.trim().slice(0, 40) : undefined,
      shift: typeof shift === 'string' ? shift.trim().slice(0, 60) : undefined,
      passcode: typeof passcode === 'string' ? passcode.trim() : undefined,
    });
    if (!updated) {
      res.status(404).json({ error: 'Staff member not found.' });
      return;
    }
    realtime.broadcast({ type: 'staff:updated' });
    res.json({ member: updated });
  });

  // Owner Control: Dedicated Staff Password Management Endpoint
  app.patch('/api/staff/:id/password', requireRole(['Owner']), async (req: AuthedRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid staff id.' });
      return;
    }

    const rawPassword =
      typeof req.body?.password === 'string'
        ? req.body.password
        : typeof req.body?.passcode === 'string'
          ? req.body.passcode
          : '';
    const cleanPassword = rawPassword.trim();
    if (cleanPassword.length < 4 || cleanPassword.length > 64) {
      res.status(400).json({ error: 'Password must be between 4 and 64 characters.' });
      return;
    }

    const existing = await db.findStaffById(id);
    if (!existing) {
      res.status(404).json({ error: 'Staff member not found.' });
      return;
    }

    const updated = await db.updateStaff(id, { passcode: cleanPassword });
    if (!updated) {
      res.status(404).json({ error: 'Staff member not found.' });
      return;
    }

    realtime.broadcast({ type: 'staff:updated' });
    res.json({ ok: true, member: updated });
  });

  // Owner Control: Change password for an entire Panel Role (Owner, Manager, Chef, Cashier, Waiter)
  app.patch('/api/panels/:role/password', requireRole(['Owner']), async (req: AuthedRequest, res: Response) => {
    const rawRole = String(req.params.role || '').trim();
    const matchedRole = VALID_ROLES.find((r) => r.toLowerCase() === rawRole.toLowerCase());
    if (!matchedRole) {
      res.status(400).json({ error: 'Invalid panel role.' });
      return;
    }

    const rawPassword =
      typeof req.body?.password === 'string'
        ? req.body.password
        : typeof req.body?.passcode === 'string'
          ? req.body.passcode
          : '';
    const cleanPassword = rawPassword.trim();
    if (cleanPassword.length < 4 || cleanPassword.length > 64) {
      res.status(400).json({ error: 'Password must be between 4 and 64 characters.' });
      return;
    }

    const allStaff = await db.listStaff();
    const targets = allStaff.filter((s) => s.role === matchedRole);
    if (targets.length === 0) {
      res.status(404).json({ error: `No staff account found for ${matchedRole} panel.` });
      return;
    }

    const updatedMembers = [];
    for (const member of targets) {
      const updated = await db.updateStaff(member.id, { passcode: cleanPassword });
      if (updated) updatedMembers.push(updated);
    }

    realtime.broadcast({ type: 'staff:updated' });
    res.json({
      ok: true,
      role: matchedRole,
      updatedCount: updatedMembers.length,
      members: updatedMembers,
    });
  });

  app.post('/api/admin/customers', requireRole(['Manager', 'Owner']), async (req: AuthedRequest, res: Response) => {
    const { name, phone, email, notes } = req.body ?? {};
    if (typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Guest name is required.' });
      return;
    }
    const customer = await db.upsertCustomer({
      name: name.trim().slice(0, 120),
      phone: typeof phone === 'string' ? phone.trim().slice(0, 40) : '',
      email: typeof email === 'string' ? email.trim().slice(0, 120) : '',
      notes: typeof notes === 'string' ? notes.trim().slice(0, 300) : '',
    });
    realtime.broadcast({ type: 'customer:updated', payload: { customer } });
    res.status(201).json({ customer });
  });

  app.post('/api/admin/reservations', requireRole(['Manager', 'Owner', 'Waiter']), async (req: AuthedRequest, res: Response) => {
    const { customerName, customerPhone, partySize, tableNumber, reservationTime, notes } = req.body ?? {};
    if (typeof customerName !== 'string' || !customerName.trim() || typeof reservationTime !== 'string' || !reservationTime.trim()) {
      res.status(400).json({ error: 'Guest name and reservation time are required.' });
      return;
    }
    const created = await db.createReservation({
      customerName: customerName.trim().slice(0, 120),
      customerPhone: typeof customerPhone === 'string' ? customerPhone.trim().slice(0, 40) : '',
      partySize: parsePositiveInt(partySize) ?? 2,
      tableNumber: tableNumber ? parsePositiveInt(tableNumber) : null,
      reservationTime: reservationTime.trim().slice(0, 40),
      status: 'Confirmed',
      notes: typeof notes === 'string' ? notes.trim().slice(0, 300) : '',
    });
    invalidatePublicTablesCache();
    realtime.broadcast({ type: 'reservation:updated', payload: { reservation: created } });
    res.status(201).json({ reservation: created });
  });

  app.patch('/api/admin/reservations/:id', requireRole(['Manager', 'Owner', 'Waiter']), async (req: AuthedRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid reservation id.' });
      return;
    }
    const { status } = req.body ?? {};
    if (status !== 'Confirmed' && status !== 'Seated' && status !== 'Completed' && status !== 'Cancelled') {
      res.status(400).json({ error: 'Invalid reservation status.' });
      return;
    }
    const updated = await db.updateReservationStatus(id, status as ReservationStatus);
    if (!updated) {
      res.status(404).json({ error: 'Reservation not found.' });
      return;
    }
    invalidatePublicTablesCache();
    realtime.broadcast({ type: 'reservation:updated', payload: { reservation: updated } });
    res.json({ reservation: updated });
  });

  app.patch('/api/admin/events/:id', requireRole(['Manager', 'Owner']), async (req: AuthedRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid inquiry id.' });
      return;
    }
    const { status } = req.body ?? {};
    if (status !== 'New' && status !== 'Contacted' && status !== 'Booked') {
      res.status(400).json({ error: 'Invalid event inquiry status.' });
      return;
    }
    const updated = await db.updateEventInquiryStatus(id, status as EventInquiryStatus);
    if (!updated) {
      res.status(404).json({ error: 'Inquiry not found.' });
      return;
    }
    realtime.broadcast({ type: 'event:updated', payload: { inquiry: updated } });
    res.json({ inquiry: updated });
  });

  app.get('/api/admin/settings', requireRole(['Manager', 'Owner']), async (_req: AuthedRequest, res: Response) => {
    const storedKey = await db.getSetting('petpooja_api_key');
    const activeKey = storedKey || process.env.PETPOOJA_API_KEY?.trim() || '';
    const restaurantGst = (await db.getSetting('gst_number')) || '27AABCM4821K1Z5';
    const cafeTagline = (await db.getSetting('cafe_tagline')) || 'Pure Vegetarian Quiet Bistro & Patisserie';
    res.json({
      petpoojaConfigured: Boolean(activeKey),
      petpoojaMaskedKey: activeKey ? `••••${activeKey.slice(-4)}` : '',
      gstNumber: restaurantGst,
      cafeTagline,
      databaseMode: db.mode,
    });
  });

  app.put('/api/admin/settings', requireRole(['Manager', 'Owner']), async (req: AuthedRequest, res: Response) => {
    const { petpoojaApiKey, gstNumber, cafeTagline } = req.body ?? {};
    if (typeof petpoojaApiKey === 'string' && petpoojaApiKey.trim()) {
      await db.setSetting('petpooja_api_key', petpoojaApiKey.trim().slice(0, 200));
    }
    if (typeof gstNumber === 'string' && gstNumber.trim()) {
      await db.setSetting('gst_number', gstNumber.trim().slice(0, 40));
    }
    if (typeof cafeTagline === 'string' && cafeTagline.trim()) {
      await db.setSetting('cafe_tagline', cafeTagline.trim().slice(0, 140));
    }
    const storedKey = await db.getSetting('petpooja_api_key');
    const activeKey = storedKey || process.env.PETPOOJA_API_KEY?.trim() || '';
    realtime.broadcast({ type: 'settings:updated' });
    res.json({
      ok: true,
      petpoojaConfigured: Boolean(activeKey),
      petpoojaMaskedKey: activeKey ? `••••${activeKey.slice(-4)}` : '',
    });
  });

  // Frontend Vite Dev Middleware or Static Production Build
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(
        express.static(distDir, {
          etag: true,
          lastModified: true,
          setHeaders: (res, filePath) => {
            if (filePath.includes(`${path.sep}assets${path.sep}`)) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            } else if (/\.(jpg|jpeg|png|webp|svg|ico|woff2)$/i.test(filePath)) {
              res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
            } else {
              res.setHeader('Cache-Control', 'public, max-age=60, must-revalidate');
            }
          },
        })
      );
      app.get('*', (_req: Request, res: Response) => {
        res.setHeader('Cache-Control', 'public, max-age=60, must-revalidate');
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const port = Number(process.env.PORT || 3000);
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`M&M Restro Cafe RMS running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
