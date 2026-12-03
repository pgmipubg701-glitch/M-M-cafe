import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  BookOpen,
  Calendar,
  Check,
  ChefHat,
  CreditCard,
  Eye,
  EyeOff,
  KeyRound,
  Package,
  Plus,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  Settings,
  Trash2,
  Users,
  Utensils,
  UtensilsCrossed,
} from 'lucide-react';
import type {
  BillRecord,
  CustomerRecord,
  EventInquiry,
  ExpenseRecord,
  InventoryItem,
  KitchenOrder,
  MenuCategory,
  MenuItem,
  ReservationRecord,
  RestaurantTable,
  StaffMember,
  StaffRole,
  TableCall,
} from '../../types.ts';
import { apiRequest, formatBillDateTime, formatInr, formatTimeShort, toLocalDateKey } from '../../lib/api.ts';
import { getDishPhotoPresentation } from '../../lib/dishArtwork.ts';
import { useRealtimeSync } from '../../lib/realtime.ts';
import { GstInvoiceModal } from '../GstInvoiceModal.tsx';
import { QrGeneratorModal } from '../QrGeneratorModal.tsx';
import { ChefWorkspace } from './ChefWorkspace.tsx';
import { WaiterWorkspace } from './WaiterWorkspace.tsx';
import { CashierWorkspace } from './CashierWorkspace.tsx';

interface AdminWorkspaceProps {
  token: string;
  role: 'Owner' | 'Manager';
  staffName: string;
}

type AdminSection =
  | 'dashboard'
  | 'kitchen'
  | 'floor'
  | 'counter'
  | 'accounts'
  | 'menu'
  | 'staff'
  | 'passwords'
  | 'billing'
  | 'inventory'
  | 'customers'
  | 'tables'
  | 'settings';

interface OverviewPayload {
  currentDate?: string;
  metrics: {
    totalSales: number;
    todaySales?: number;
    todayOrdersCount?: number;
    todayExpenses?: number;
    todayNetProfit?: number;
    totalExpenses: number;
    netProfit: number;
    billsToday: number;
    activeOrdersCount?: number;
    pendingBillsCount?: number;
    openTablesCount: number;
    lowStockCount: number;
    cashSales: number;
    onlineSales: number;
    creditSales: number;
  };
  tables: RestaurantTable[];
  orders: KitchenOrder[];
  todayOrders?: KitchenOrder[];
  historyOrders?: KitchenOrder[];
  bills: BillRecord[];
  todayBills?: BillRecord[];
  historyBills?: BillRecord[];
  calls?: TableCall[];
  expenses: ExpenseRecord[];
  inventory: InventoryItem[];
  staff: StaffMember[];
  customers: CustomerRecord[];
  reservations: ReservationRecord[];
  events: EventInquiry[];
  menu: MenuItem[];
  syncedAt?: string;
}

const NAV_ITEMS: Array<{ id: AdminSection; label: string; icon: typeof BarChart3 }> = [
  { id: 'dashboard', label: 'Dashboard', icon: BarChart3 },
  { id: 'kitchen', label: 'Chef KDS', icon: ChefHat },
  { id: 'floor', label: 'Waiter Floor', icon: Bell },
  { id: 'counter', label: 'Cashier POS', icon: Receipt },
  { id: 'accounts', label: 'Accounts', icon: CreditCard },
  { id: 'menu', label: 'Menu Manager', icon: UtensilsCrossed },
  { id: 'staff', label: 'Staff Manager', icon: Users },
  { id: 'passwords', label: 'Panel Passwords', icon: KeyRound },
  { id: 'billing', label: 'Billing & History', icon: Receipt },
  { id: 'inventory', label: 'Inventory', icon: Package },
  { id: 'customers', label: 'Customers CRM', icon: BookOpen },
  { id: 'tables', label: 'Tables & Reservations', icon: Calendar },
  { id: 'settings', label: 'Settings & QR', icon: Settings },
];

const PANEL_PASSWORD_ITEMS: Array<{ role: StaffRole; title: string; description: string }> = [
  { role: 'Owner', title: 'Owner Panel (Your Own Password)', description: 'Full management, accounts & password control' },
  { role: 'Manager', title: 'Manager Panel', description: 'Floor operations, menu, inventory & CRM' },
  { role: 'Chef', title: 'Chef / Kitchen Panel (KDS)', description: 'Kitchen tickets, prep queue & dish stock' },
  { role: 'Cashier', title: 'Cashier Billing Panel', description: 'GST billing, discounts & table settlement' },
  { role: 'Waiter', title: 'Waiter Floor Panel', description: 'Table service, serving & call alerts' },
];

function getOrderBadgeClass(status: KitchenOrder['status']): string {
  if (status === 'New') return 'bg-[#FEF7DC] text-[#8C6200]';
  if (status === 'Preparing') return 'bg-[#E5F0FC] text-[#19569B]';
  if (status === 'Ready') return 'bg-[#E6F4EC] text-[#1E6E46]';
  return 'bg-[#EDEAE3] text-[#545E58]';
}

export function AdminWorkspace({ token, role, staffName }: AdminWorkspaceProps) {
  const [section, setSection] = useState<AdminSection>('dashboard');
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [invoiceBill, setInvoiceBill] = useState<BillRecord | null>(null);
  const [qrOpen, setQrOpen] = useState(false);

  const [expenseForm, setExpenseForm] = useState({
    title: '',
    category: 'Ingredients',
    amount: '',
    paymentMode: 'UPI',
  });
  const [menuForm, setMenuForm] = useState({
    name: '',
    category: 'Food' as MenuCategory,
    subcategory: 'Specials',
    description: '',
    priceInr: '',
    prepMins: '15',
    isJainAvailable: true,
    isVegan: false,
  });
  const [staffForm, setStaffForm] = useState({
    name: '',
    role: 'Waiter' as StaffRole,
    phone: '',
    shift: 'General',
    passcode: '',
  });
  const [passcodeDrafts, setPasscodeDrafts] = useState<Record<number, string>>({});
  const [savingPasswordId, setSavingPasswordId] = useState<number | null>(null);
  const [panelPasswordDrafts, setPanelPasswordDrafts] = useState<Record<StaffRole, string>>({
    Owner: '',
    Manager: '',
    Chef: '',
    Cashier: '',
    Waiter: '',
  });
  const [panelShowPassword, setPanelShowPassword] = useState<Record<StaffRole, boolean>>({
    Owner: false,
    Manager: false,
    Chef: false,
    Cashier: false,
    Waiter: false,
  });
  const [savingPanelRole, setSavingPanelRole] = useState<StaffRole | 'ALL' | null>(null);
  const [currentDateKey, setCurrentDateKey] = useState<string>(() => toLocalDateKey(new Date()));
  const [historyFilter, setHistoryFilter] = useState<'all' | 'history' | 'today'>('all');
  const [invForm, setInvForm] = useState({
    name: '',
    unit: 'kg',
    quantity: '',
    minThreshold: '',
    costPerUnit: '',
    supplier: '',
  });
  const [customerForm, setCustomerForm] = useState({
    name: '',
    phone: '',
    email: '',
    notes: '',
  });
  const [resForm, setResForm] = useState({
    customerName: '',
    customerPhone: '',
    partySize: '4',
    tableNumber: '1',
    reservationTime: `${toLocalDateKey(new Date())} 19:30`,
    notes: '',
  });
  const [billSearch, setBillSearch] = useState('');

  const [settingsState, setSettingsState] = useState({
    petpoojaConfigured: false,
    petpoojaMaskedKey: '',
    gstNumber: '27AABCM4821K1Z5',
    cafeTagline: 'Pure Vegetarian Quiet Bistro & Patisserie',
    databaseMode: 'memory',
  });
  const [petpoojaInput, setPetpoojaInput] = useState('');

  const notify = (kind: 'ok' | 'err', text: string) => {
    setFeedback({ kind, text });
  };

  const syncTimerRef = useRef<number | null>(null);
  const latestSeqRef = useRef<number>(0);

  const loadSettings = useCallback(async () => {
    try {
      const setRes = await apiRequest<typeof settingsState>('/api/admin/settings', { token });
      setSettingsState(setRes);
    } catch {
      // Non-blocking settings refresh
    }
  }, [token]);

  const loadAll = useCallback(async () => {
    const seq = ++latestSeqRef.current;
    const activeDate = toLocalDateKey(new Date()) || currentDateKey;
    if (activeDate !== currentDateKey) {
      setCurrentDateKey(activeDate);
    }
    try {
      const tzOffset = new Date().getTimezoneOffset();
      const ovRes = await apiRequest<OverviewPayload>(
        `/api/admin/overview?date=${encodeURIComponent(activeDate)}&tzOffset=${encodeURIComponent(String(tzOffset))}`,
        { token }
      );
      if (seq === latestSeqRef.current) {
        setData(ovRes);
      }
    } catch (err) {
      if (seq === latestSeqRef.current) {
        notify('err', err instanceof Error ? err.message : 'Unable to load management console.');
      }
    } finally {
      setLoading(false);
    }
  }, [token, currentDateKey]);

  const scheduleSync = useCallback(() => {
    if (syncTimerRef.current !== null) return;
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null;
      void loadAll();
    }, 80);
  }, [loadAll]);

  useEffect(() => {
    void loadAll();
    void loadSettings();
    const timer = window.setInterval(() => {
      void loadAll();
    }, 3000);
    // Check for 12:00 AM midnight date change every 5 seconds and reset Today's view automatically
    const midnightTimer = window.setInterval(() => {
      const nextDateKey = toLocalDateKey(new Date());
      setCurrentDateKey((prev) => (prev !== nextDateKey ? nextDateKey : prev));
    }, 5000);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(midnightTimer);
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
    };
  }, [loadAll, loadSettings]);

  useRealtimeSync({
    channel: 'staff',
    token,
    onEvent: (msg) => {
      if (msg.type === 'connected') return;

      if (msg.type === 'settings:updated') {
        void loadSettings();
      }

      // Apply incoming order/call/bill/table/expense/inventory payloads immediately to React state
      setData((prev) => {
        if (!prev) return prev;
        if (msg.type === 'order:created' || msg.type === 'order:updated') {
          const incoming = msg.payload?.order as KitchenOrder | undefined;
          if (incoming && typeof incoming.id === 'number') {
            const exists = prev.orders.some((o) => o.id === incoming.id);
            const orders = (
              exists ? prev.orders.map((o) => (o.id === incoming.id ? incoming : o)) : [incoming, ...prev.orders]
            )
              .slice()
              .sort((a, b) => b.id - a.id);
            const tables =
              msg.type === 'order:created'
                ? prev.tables.map((t) =>
                    t.tableNumber === incoming.tableNumber && (t.status === 'Available' || t.status === 'Reserved')
                      ? { ...t, status: 'Occupied' as const }
                      : t
                  )
                : prev.tables;
            return { ...prev, orders, tables };
          }
        }
        if (msg.type === 'call:created' || msg.type === 'call:updated') {
          const incoming = msg.payload?.call as TableCall | undefined;
          if (incoming && typeof incoming.id === 'number') {
            const prevCalls = prev.calls ?? [];
            const exists = prevCalls.some((c) => c.id === incoming.id);
            const calls = (
              exists ? prevCalls.map((c) => (c.id === incoming.id ? incoming : c)) : [incoming, ...prevCalls]
            )
              .slice()
              .sort((a, b) => b.id - a.id);
            const tables =
              incoming.callType === 'Bill' && incoming.status === 'Open'
                ? prev.tables.map((t) =>
                    t.tableNumber === incoming.tableNumber ? { ...t, status: 'Billing' as const } : t
                  )
                : prev.tables;
            return { ...prev, calls, tables };
          }
        }
        if (msg.type === 'bill:created' || msg.type === 'bill:updated') {
          const incoming = msg.payload?.bill as BillRecord | undefined;
          if (incoming && typeof incoming.id === 'number') {
            const exists = prev.bills.some((b) => b.id === incoming.id);
            const bills = (
              exists ? prev.bills.map((b) => (b.id === incoming.id ? incoming : b)) : [incoming, ...prev.bills]
            )
              .slice()
              .sort((a, b) => b.id - a.id);
            return { ...prev, bills };
          }
        }
        if (msg.type === 'table:updated') {
          const incoming = msg.payload?.table as RestaurantTable | undefined;
          if (incoming && typeof incoming.tableNumber === 'number') {
            const tables = prev.tables.map((t) => (t.tableNumber === incoming.tableNumber ? incoming : t));
            return { ...prev, tables };
          }
        }
        if (msg.type === 'expense:created') {
          const incoming = msg.payload?.expense as ExpenseRecord | undefined;
          if (incoming && typeof incoming.id === 'number') {
            const exists = prev.expenses.some((e) => e.id === incoming.id);
            const expenses = exists ? prev.expenses : [incoming, ...prev.expenses];
            return { ...prev, expenses };
          }
        }
        if (msg.type === 'inventory:updated') {
          const incoming = msg.payload?.item as InventoryItem | undefined;
          if (incoming && typeof incoming.id === 'number') {
            const exists = prev.inventory.some((i) => i.id === incoming.id);
            const inventory = exists
              ? prev.inventory.map((i) => (i.id === incoming.id ? incoming : i))
              : [...prev.inventory, incoming];
            return { ...prev, inventory };
          }
        }
        return prev;
      });

      scheduleSync();
    },
    onReconnect: () => {
      void loadAll();
    },
  });

  const handleQuickOrderStatus = async (orderId: number, status: KitchenOrder['status']) => {
    try {
      await apiRequest(`/api/kds/orders/${orderId}`, {
        method: 'PATCH',
        token,
        body: { status },
      });
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Unable to update kitchen order.');
    }
  };

  const handleQuickCallUpdate = async (callId: number, status: TableCall['status']) => {
    try {
      await apiRequest(`/api/waiter/calls/${callId}`, {
        method: 'PATCH',
        token,
        body: { status, assignedWaiter: staffName },
      });
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Unable to update table call.');
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/expenses', {
        method: 'POST',
        token,
        body: { ...expenseForm, amount: Number(expenseForm.amount) },
      });
      setExpenseForm({ title: '', category: 'Ingredients', amount: '', paymentMode: 'UPI' });
      notify('ok', 'Expense logged.');
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not add expense.');
    }
  };

  const handleAddMenu = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/menu', {
        method: 'POST',
        token,
        body: {
          ...menuForm,
          priceInr: Number(menuForm.priceInr),
          prepMins: Number(menuForm.prepMins) || 15,
        },
      });
      setMenuForm({
        name: '',
        category: 'Food',
        subcategory: 'Specials',
        description: '',
        priceInr: '',
        prepMins: '15',
        isJainAvailable: true,
        isVegan: false,
      });
      notify('ok', 'Pure-vegetarian dish added to menu.');
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not add dish.');
    }
  };

  const handleToggleMenu = async (item: MenuItem) => {
    try {
      await apiRequest(`/api/menu/${item.id}`, {
        method: 'PATCH',
        token,
        body: { available: !item.available },
      });
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not update dish.');
    }
  };

  const handleDeleteMenu = async (id: number) => {
    try {
      await apiRequest(`/api/menu/${id}`, { method: 'DELETE', token });
      notify('ok', 'Dish removed from menu.');
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not delete dish.');
    }
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/staff', {
        method: 'POST',
        token,
        body: staffForm,
      });
      setStaffForm({ name: '', role: 'Waiter', phone: '', shift: 'General', passcode: '' });
      notify('ok', 'Staff member added.');
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not add staff.');
    }
  };

  const handleToggleStaff = async (member: StaffMember) => {
    try {
      await apiRequest(`/api/admin/staff/${member.id}`, {
        method: 'PATCH',
        token,
        body: { active: !member.active },
      });
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not update staff status.');
    }
  };

  const handleUpdateStaffPasscode = async (member: StaffMember) => {
    const nextPass = (passcodeDrafts[member.id] ?? '').trim();
    if (nextPass.length < 4 || nextPass.length > 64) {
      notify('err', 'New password must be between 4 and 64 characters.');
      return;
    }
    setSavingPasswordId(member.id);
    try {
      if (role === 'Owner') {
        await apiRequest(`/api/staff/${member.id}/password`, {
          method: 'PATCH',
          token,
          body: { password: nextPass },
        });
      } else {
        await apiRequest(`/api/admin/staff/${member.id}`, {
          method: 'PATCH',
          token,
          body: { passcode: nextPass },
        });
      }
      setPasscodeDrafts((prev) => ({ ...prev, [member.id]: '' }));
      notify('ok', `Password changed for ${member.name} (${member.role}). They can log in immediately with the new password.`);
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setSavingPasswordId(null);
    }
  };

  const handleUpdatePanelPassword = async (panelRole: StaffRole) => {
    if (role !== 'Owner') return;
    const nextPass = (panelPasswordDrafts[panelRole] ?? '').trim();
    if (nextPass.length < 4 || nextPass.length > 64) {
      notify('err', `${panelRole} Panel password must be between 4 and 64 characters.`);
      return;
    }
    setSavingPanelRole(panelRole);
    try {
      await apiRequest(`/api/panels/${panelRole}/password`, {
        method: 'PATCH',
        token,
        body: { password: nextPass },
      });
      setPanelPasswordDrafts((prev) => ({ ...prev, [panelRole]: '' }));
      notify(
        'ok',
        panelRole === 'Owner'
          ? 'Owner Panel password changed! Your current session remains active, and all future Owner logins require the new password.'
          : `${panelRole} Panel password changed! Staff can log in immediately with the new password.`
      );
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : `Could not update ${panelRole} Panel password.`);
    } finally {
      setSavingPanelRole(null);
    }
  };

  const handleUpdateAllEnteredPanelPasswords = async () => {
    if (role !== 'Owner') return;
    const entries = PANEL_PASSWORD_ITEMS.map((item) => ({
      role: item.role,
      password: (panelPasswordDrafts[item.role] ?? '').trim(),
    })).filter((entry) => entry.password.length > 0);

    if (entries.length === 0) {
      notify('err', 'Enter a new password for at least one panel first.');
      return;
    }
    const invalid = entries.find((e) => e.password.length < 4 || e.password.length > 64);
    if (invalid) {
      notify('err', `${invalid.role} Panel password must be between 4 and 64 characters.`);
      return;
    }

    setSavingPanelRole('ALL');
    try {
      const updatedRoles: StaffRole[] = [];
      for (const entry of entries) {
        await apiRequest(`/api/panels/${entry.role}/password`, {
          method: 'PATCH',
          token,
          body: { password: entry.password },
        });
        updatedRoles.push(entry.role);
      }
      setPanelPasswordDrafts((prev) => {
        const next = { ...prev };
        for (const r of updatedRoles) next[r] = '';
        return next;
      });
      notify('ok', `Updated passwords for: ${updatedRoles.join(', ')}. New passwords work immediately on login.`);
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not update panel passwords.');
    } finally {
      setSavingPanelRole(null);
    }
  };

  const handleAddInventory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/inventory', {
        method: 'POST',
        token,
        body: {
          ...invForm,
          quantity: Number(invForm.quantity),
          minThreshold: Number(invForm.minThreshold),
          costPerUnit: Number(invForm.costPerUnit),
        },
      });
      setInvForm({ name: '', unit: 'kg', quantity: '', minThreshold: '', costPerUnit: '', supplier: '' });
      notify('ok', 'Inventory ingredient added.');
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not add inventory.');
    }
  };

  const handleAdjustInventory = async (item: InventoryItem, delta: number) => {
    try {
      await apiRequest(`/api/admin/inventory/${item.id}`, {
        method: 'PATCH',
        token,
        body: { quantity: Math.max(0, Number((item.quantity + delta).toFixed(2))) },
      });
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not adjust stock.');
    }
  };

  const handleAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/customers', {
        method: 'POST',
        token,
        body: customerForm,
      });
      setCustomerForm({ name: '', phone: '', email: '', notes: '' });
      notify('ok', 'Customer saved to CRM.');
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not save customer.');
    }
  };

  const handleAddReservation = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/reservations', {
        method: 'POST',
        token,
        body: {
          ...resForm,
          partySize: Number(resForm.partySize) || 2,
          tableNumber: resForm.tableNumber ? Number(resForm.tableNumber) : null,
        },
      });
      setResForm({
        customerName: '',
        customerPhone: '',
        partySize: '4',
        tableNumber: '1',
        reservationTime: `${new Date().toISOString().slice(0, 10)} 19:30`,
        notes: '',
      });
      notify('ok', 'Reservation added.');
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not add reservation.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PUT',
        token,
        body: {
          petpoojaApiKey: petpoojaInput.trim() || undefined,
          gstNumber: settingsState.gstNumber,
          cafeTagline: settingsState.cafeTagline,
        },
      });
      setPetpoojaInput('');
      notify('ok', 'Settings saved securely on server.');
      await loadAll();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not save settings.');
    }
  };

  // Compute reactive aggregations strictly scoped to currentDateKey so stats reset cleanly at 12:00 AM
  const liveStats = useMemo(() => {
    const bills = data?.bills ?? [];
    const orders = data?.orders ?? [];
    const calls = data?.calls ?? [];
    const expenses = data?.expenses ?? [];
    const inventory = data?.inventory ?? [];
    const tables = data?.tables ?? [];

    const todayOrders = orders.filter((o) => toLocalDateKey(o.createdAt) === currentDateKey);
    const historyOrders = orders.filter((o) => toLocalDateKey(o.createdAt) !== currentDateKey);
    const todayBills = bills.filter((b) => toLocalDateKey(b.createdAt) === currentDateKey);
    const historyBills = bills.filter((b) => toLocalDateKey(b.createdAt) !== currentDateKey);
    const todayCalls = calls.filter((c) => toLocalDateKey(c.createdAt) === currentDateKey);

    const todayPaidBills = todayBills.filter((b) => b.paymentStatus === 'Paid');
    const todayPendingBills = todayBills.filter((b) => b.paymentStatus !== 'Paid');
    const todaySales = Number(
      todayPaidBills.reduce((acc, b) => acc + b.totalAmount, 0).toFixed(2)
    );
    const todayExpenses = Number(
      expenses
        .filter((e) => (e.expenseDate || toLocalDateKey(e.createdAt)) === currentDateKey)
        .reduce((acc, e) => acc + e.amount, 0)
        .toFixed(2)
    );
    const todayNetProfit = Number((todaySales - todayExpenses).toFixed(2));

    const paidBills = bills.filter((b) => b.paymentStatus === 'Paid');
    const totalSales = Number(paidBills.reduce((acc, b) => acc + b.totalAmount, 0).toFixed(2));
    const totalExpenses = Number(expenses.reduce((acc, e) => acc + e.amount, 0).toFixed(2));
    const netProfit = Number((totalSales - totalExpenses).toFixed(2));
    const cashSales = Number(
      paidBills.filter((b) => b.paymentMethod === 'Cash').reduce((acc, b) => acc + b.totalAmount, 0).toFixed(2)
    );
    const onlineSales = Number(
      paidBills
        .filter((b) => b.paymentMethod === 'UPI' || b.paymentMethod === 'Card')
        .reduce((acc, b) => acc + b.totalAmount, 0)
        .toFixed(2)
    );
    const creditSales = Number(
      bills
        .filter((b) => b.paymentMethod === 'Credit' || b.paymentStatus === 'Pending')
        .reduce((acc, b) => acc + b.totalAmount, 0)
        .toFixed(2)
    );

    const activeOrders = todayOrders.filter((o) => o.status !== 'Paid' && o.status !== 'Cancelled');
    const newKotCount = activeOrders.filter((o) => o.status === 'New').length;
    const preparingKotCount = activeOrders.filter((o) => o.status === 'Preparing').length;
    const readyKotCount = activeOrders.filter((o) => o.status === 'Ready').length;
    const unbilledRunningTotal = Number(activeOrders.reduce((acc, o) => acc + o.totalAmount, 0).toFixed(2));

    const openCalls = calls.filter((c) => c.status !== 'Resolved');
    const lowStockItems = inventory.filter((i) => i.quantity <= i.minThreshold);
    const openTablesCount = tables.filter((t) => t.status === 'Occupied' || t.status === 'Billing').length;

    const activityLogs = [
      ...todayOrders.slice(0, 8).map((o) => ({
        id: `ord-${o.id}`,
        title: `Order KOT #${o.id} · Table ${o.tableNumber}`,
        detail: `${o.status} · ${o.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}`,
        amount: formatInr(o.totalAmount),
        ts: o.updatedAt || o.createdAt,
      })),
      ...todayBills.slice(0, 8).map((b) => ({
        id: `bill-${b.id}`,
        title: `Invoice ${b.invoiceNumber} · Table ${b.tableNumber}`,
        detail: `${b.paymentMethod} (${b.paymentStatus}) · ${b.cashierName}`,
        amount: formatInr(b.totalAmount),
        ts: b.createdAt,
      })),
      ...todayCalls.slice(0, 6).map((c) => ({
        id: `call-${c.id}`,
        title: `Table ${c.tableNumber} · ${c.callType === 'Bill' ? 'Bill Request' : 'Waiter Call'}`,
        detail: c.status + (c.assignedWaiter ? ` · ${c.assignedWaiter}` : ''),
        amount: c.status,
        ts: c.createdAt,
      })),
    ]
      .sort((a, b) => new Date(b.ts).getTime() - new Date(a.ts).getTime())
      .slice(0, 8);

    return {
      todayOrders,
      historyOrders,
      todayBills,
      historyBills,
      todaySales,
      todayExpenses,
      todayNetProfit,
      totalSales,
      totalExpenses,
      netProfit,
      cashSales,
      onlineSales,
      creditSales,
      billsToday: todayBills.length,
      pendingBillsCount: todayPendingBills.length,
      pendingBillsAmount: Number(todayPendingBills.reduce((acc, b) => acc + b.totalAmount, 0).toFixed(2)),
      activeOrders,
      newKotCount,
      preparingKotCount,
      readyKotCount,
      unbilledRunningTotal,
      openCalls,
      lowStockItems,
      openTablesCount,
      activityLogs,
    };
  }, [data, currentDateKey]);

  if (loading || !data) {
    return <p className="py-10 text-sm text-[#718078]">Loading management workspace...</p>;
  }

  const {
    todayOrders,
    historyOrders,
    todayBills,
    historyBills,
    todaySales,
    todayNetProfit,
    totalExpenses,
    netProfit,
    cashSales,
    onlineSales,
    creditSales,
    billsToday,
    pendingBillsCount,
    pendingBillsAmount,
    activeOrders,
    newKotCount,
    preparingKotCount,
    readyKotCount,
    unbilledRunningTotal,
    openCalls,
    lowStockItems,
    openTablesCount,
    activityLogs,
  } = liveStats;

  const scopedBills =
    historyFilter === 'history' ? historyBills : historyFilter === 'today' ? todayBills : data.bills;
  const scopedOrders =
    historyFilter === 'history' ? historyOrders : historyFilter === 'today' ? todayOrders : data.orders;

  const filteredBills = scopedBills.filter((b) => {
    const q = billSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      b.invoiceNumber.toLowerCase().includes(q) ||
      b.customerName.toLowerCase().includes(q) ||
      `table ${b.tableNumber}`.includes(q)
    );
  });

  const filteredHistoryOrders = scopedOrders.filter((o) => {
    const q = billSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      `kot #${o.id}`.includes(q) ||
      `table ${o.tableNumber}`.includes(q) ||
      o.items.some((i) => i.name.toLowerCase().includes(q))
    );
  });

  return (
    <>
      <div className={`space-y-6 ${invoiceBill ? 'no-print' : ''}`}>
      {/* Header + Horizontal Tab Filter Pills */}
      <div className="space-y-4 border-b border-[#E7E5DF] pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="bistro-eyebrow">{role} Management Console</p>
            <h2 className="mt-0.5 font-display text-2xl font-semibold text-[#26342E]">
              {NAV_ITEMS.find((n) => n.id === section)?.label}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {role === 'Owner' && (
              <button
                type="button"
                onClick={() => setSection('passwords')}
                className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-semibold transition-colors ${
                  section === 'passwords'
                    ? 'border-[#47725E] bg-[#47725E] text-[#FFFFFF]'
                    : 'border-[#E7E5DF] bg-[#FFFFFF] text-[#345646] hover:border-[#47725E]'
                }`}
              >
                <KeyRound className="h-3.5 w-3.5" />
                Change Panel Passwords
              </button>
            )}
            <button
              type="button"
              onClick={loadAll}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E7E5DF] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#26342E] hover:border-[#47725E]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Sync Data
            </button>
          </div>
        </div>

        <nav className="flex flex-wrap items-center gap-2">
          {NAV_ITEMS.filter((item) => item.id !== 'passwords' || role === 'Owner').map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#47725E] text-[#FFFFFF]'
                    : 'bg-[#F5F3EC] text-[#718078] hover:text-[#26342E]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {feedback && (
        <div
          className={`rounded-[12px] px-4 py-3 text-sm font-medium ${
            feedback.kind === 'ok'
              ? 'bg-[#E6F4EC] text-[#1E6E46]'
              : 'bg-[#F6EBE5] text-[#B43F3B]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* 1. DASHBOARD */}
      {section === 'dashboard' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#718078]">
            <span>
              Business Date: <strong className="text-[#26342E]">{currentDateKey}</strong> (resets automatically at 12:00 AM; past records move to History)
            </span>
            {historyOrders.length + historyBills.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setHistoryFilter('history');
                  setSection('billing');
                }}
                className="font-semibold text-[#345646] hover:underline"
              >
                View Previous Days History ({historyBills.length} bills · {historyOrders.length} orders) &rarr;
              </button>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {[
              { label: "Today's Sales", value: formatInr(todaySales), tone: 'text-[#345646]' },
              {
                label: "Today's Orders",
                value: `${todayOrders.length} (${activeOrders.length} Active)`,
                tone: 'text-[#26342E]',
              },
              {
                label: 'Pending Bills',
                value: `${pendingBillsCount} (${formatInr(pendingBillsAmount)})`,
                tone: pendingBillsCount > 0 ? 'text-[#C38B42]' : 'text-[#26342E]',
              },
              { label: "Today's Net", value: formatInr(todayNetProfit), tone: 'text-[#345646]' },
              { label: 'Open Tables', value: `${openTablesCount} / 12`, tone: 'text-[#26342E]' },
            ].map((kpi) => (
              <div key={kpi.label} className="bistro-card p-5">
                <p className="bistro-eyebrow">{kpi.label}</p>
                <p className={`mt-2 text-xl font-bold tabular-nums ${kpi.tone}`}>{kpi.value}</p>
              </div>
            ))}
          </div>

          {/* All Panels Live Hub */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <button
              type="button"
              onClick={() => setSection('tables')}
              className="bistro-card p-5 text-left transition-colors hover:border-[#47725E]"
            >
              <div className="flex items-center justify-between">
                <span className="bistro-eyebrow">Customer QR Tables</span>
                <Utensils className="h-4 w-4 text-[#47725E]" />
              </div>
              <p className="mt-2 text-lg font-bold tabular-nums text-[#26342E]">
                {openTablesCount} Active · {formatInr(unbilledRunningTotal)}
              </p>
              <p className="mt-1 text-xs font-medium text-[#345646]">Open live tables &rarr;</p>
            </button>

            <button
              type="button"
              onClick={() => setSection('kitchen')}
              className="bistro-card p-5 text-left transition-colors hover:border-[#47725E]"
            >
              <div className="flex items-center justify-between">
                <span className="bistro-eyebrow">Chef Kitchen (KDS)</span>
                <ChefHat className="h-4 w-4 text-[#47725E]" />
              </div>
              <p className="mt-2 text-lg font-bold tabular-nums text-[#26342E]">
                {newKotCount} New · {preparingKotCount} Prep · {readyKotCount} Ready
              </p>
              <p className="mt-1 text-xs font-medium text-[#345646]">Manage live KOTs &rarr;</p>
            </button>

            <button
              type="button"
              onClick={() => setSection('floor')}
              className="bistro-card p-5 text-left transition-colors hover:border-[#47725E]"
            >
              <div className="flex items-center justify-between">
                <span className="bistro-eyebrow">Waiter Floor &amp; Calls</span>
                <Bell className="h-4 w-4 text-[#C38B42]" />
              </div>
              <p className="mt-2 text-lg font-bold tabular-nums text-[#26342E]">
                {openCalls.length} Calls · {readyKotCount} Ready
              </p>
              <p className="mt-1 text-xs font-medium text-[#345646]">Open waiter floor &rarr;</p>
            </button>

            <button
              type="button"
              onClick={() => setSection('counter')}
              className="bistro-card p-5 text-left transition-colors hover:border-[#47725E]"
            >
              <div className="flex items-center justify-between">
                <span className="bistro-eyebrow">Cashier Billing POS</span>
                <Receipt className="h-4 w-4 text-[#47725E]" />
              </div>
              <p className="mt-2 text-lg font-bold tabular-nums text-[#26342E]">
                {billsToday} Bills · {pendingBillsCount} Pending
              </p>
              <p className="mt-1 text-xs font-medium text-[#345646]">Open cashier counter &rarr;</p>
            </button>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="bistro-card p-5">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-semibold text-[#26342E]">
                  Today&apos;s Kitchen Orders
                </h3>
                <button
                  type="button"
                  onClick={() => setSection('kitchen')}
                  className="text-xs font-semibold text-[#345646] hover:underline"
                >
                  Open Chef KDS
                </button>
              </div>
              {todayOrders.length === 0 ? (
                <p className="mt-4 text-sm text-[#718078]">No orders placed yet today ({currentDateKey}).</p>
              ) : (
                <div className="mt-4 space-y-3">
                  {todayOrders.slice(0, 6).map((ord) => (
                    <div
                      key={ord.id}
                      className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7E5DF] pb-2.5 text-sm last:border-none"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[#26342E]">
                            KOT #{ord.id} · Table {ord.tableNumber}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${getOrderBadgeClass(
                              ord.status
                            )}`}
                          >
                            {ord.status}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#718078]">
                          {formatTimeShort(ord.createdAt)} · {ord.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {ord.status === 'New' && (
                          <button
                            type="button"
                            onClick={() => handleQuickOrderStatus(ord.id, 'Preparing')}
                            className="rounded-full bg-[#E8F0EB] px-2.5 py-1 text-[11px] font-semibold text-[#345646] hover:bg-[#47725E] hover:text-white"
                          >
                            Prepare
                          </button>
                        )}
                        {ord.status === 'Preparing' && (
                          <button
                            type="button"
                            onClick={() => handleQuickOrderStatus(ord.id, 'Ready')}
                            className="rounded-full bg-[#E8F0EB] px-2.5 py-1 text-[11px] font-semibold text-[#345646] hover:bg-[#47725E] hover:text-white"
                          >
                            Ready
                          </button>
                        )}
                        {ord.status === 'Ready' && (
                          <button
                            type="button"
                            onClick={() => handleQuickOrderStatus(ord.id, 'Served')}
                            className="rounded-full bg-[#47725E] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#345646]"
                          >
                            Serve
                          </button>
                        )}
                        <span className="font-bold tabular-nums text-[#345646]">
                          {formatInr(ord.totalAmount)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bistro-card p-5">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-semibold text-[#26342E]">
                  Live Waiter &amp; Bill Calls
                </h3>
                <button
                  type="button"
                  onClick={() => setSection('floor')}
                  className="text-xs font-semibold text-[#345646] hover:underline"
                >
                  Open Waiter Floor
                </button>
              </div>
              {openCalls.length === 0 ? (
                <p className="mt-4 text-sm text-[#718078]">No pending table calls right now.</p>
              ) : (
                <div className="mt-4 space-y-2.5">
                  {openCalls.map((call) => (
                    <div
                      key={call.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-[#26342E]">
                          Table {call.tableNumber} · {call.callType === 'Bill' ? 'Requested Bill' : 'Called Waiter'}
                        </p>
                        <p className="text-[#718078]">
                          {call.status} · {formatTimeShort(call.createdAt)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {call.status === 'Open' && (
                          <button
                            type="button"
                            onClick={() => handleQuickCallUpdate(call.id, 'Acknowledged')}
                            className="rounded-full border border-[#E7E5DF] bg-[#FFFFFF] px-2.5 py-1 font-semibold text-[#26342E]"
                          >
                            Acknowledge
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleQuickCallUpdate(call.id, 'Resolved')}
                          className="inline-flex items-center gap-1 rounded-full bg-[#47725E] px-2.5 py-1 font-semibold text-white hover:bg-[#345646]"
                        >
                          <Check className="h-3 w-3" />
                          Resolve
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="bistro-card p-5">
              <h3 className="font-display text-lg font-semibold text-[#26342E]">Live Activity Feed</h3>
              {activityLogs.length === 0 ? (
                <p className="mt-3 text-sm text-[#718078]">No restaurant activity recorded yet today.</p>
              ) : (
                <div className="mt-4 space-y-2.5">
                  {activityLogs.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-2 border-b border-[#E7E5DF] pb-2 text-xs last:border-none"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[#26342E]">{entry.title}</p>
                        <p className="truncate text-[#718078]">
                          {formatTimeShort(entry.ts)} · {entry.detail}
                        </p>
                      </div>
                      <span className="shrink-0 font-bold tabular-nums text-[#345646]">{entry.amount}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bistro-card p-5">
              <h3 className="font-display text-lg font-semibold text-[#26342E]">Low-Stock Alerts</h3>
              {lowStockItems.length === 0 ? (
                <p className="mt-3 text-sm text-[#718078]">All pantry ingredients are above threshold.</p>
              ) : (
                <div className="mt-4 space-y-2.5">
                  {lowStockItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between rounded-[12px] bg-[#F6EBE5] px-4 py-3 text-sm"
                    >
                      <div>
                        <p className="font-semibold text-[#26342E]">{item.name}</p>
                        <p className="text-xs text-[#718078]">
                          Min {item.minThreshold} {item.unit} · {item.supplier}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-bold tabular-nums text-[#B43F3B]">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        {item.quantity} {item.unit}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* LIVE EMBEDDED PANELS CONNECTED DIRECTLY INSIDE OWNER & MANAGER CONSOLE */}
      {section === 'kitchen' && <ChefWorkspace token={token} staffName={staffName} />}
      {section === 'floor' && <WaiterWorkspace token={token} staffName={staffName} />}
      {section === 'counter' && <CashierWorkspace token={token} staffName={staffName} />}

      {/* 2. ACCOUNTS */}
      {section === 'accounts' && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {[
              { label: 'Cash Sales', val: formatInr(cashSales) },
              { label: 'Online (UPI / Card)', val: formatInr(onlineSales) },
              { label: 'Credit / Pending', val: formatInr(creditSales) },
              { label: 'Total Expenses', val: formatInr(totalExpenses) },
              { label: 'Net Profit', val: formatInr(netProfit) },
            ].map((card) => (
              <div key={card.label} className="bistro-card p-5">
                <p className="bistro-eyebrow">{card.label}</p>
                <p className="mt-2 text-xl font-bold tabular-nums text-[#345646]">{card.val}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            <form onSubmit={handleAddExpense} className="bistro-card space-y-3 p-5 lg:col-span-5">
              <h3 className="font-display text-lg font-semibold text-[#26342E]">Record Expense</h3>
              <input
                required
                type="text"
                placeholder="Expense title (e.g. Fresh Dairy)"
                value={expenseForm.title}
                onChange={(e) => setExpenseForm({ ...expenseForm, title: e.target.value })}
                className="w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  type="number"
                  min={1}
                  placeholder="Amount (₹)"
                  value={expenseForm.amount}
                  onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })}
                  className="w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
                />
                <select
                  value={expenseForm.paymentMode}
                  onChange={(e) => setExpenseForm({ ...expenseForm, paymentMode: e.target.value })}
                  className="w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
                >
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                </select>
              </div>
              <input
                type="text"
                placeholder="Category (Ingredients, Utilities, Staff)"
                value={expenseForm.category}
                onChange={(e) => setExpenseForm({ ...expenseForm, category: e.target.value })}
                className="w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-[12px] bg-[#47725E] py-2.5 text-sm font-semibold text-[#FFFFFF] hover:bg-[#345646]"
              >
                <Plus className="h-4 w-4" />
                Add Expense
              </button>
            </form>

            <div className="bistro-card min-w-0 overflow-x-auto lg:col-span-7">
              <div className="border-b border-[#E7E5DF] px-5 py-4">
                <h3 className="font-display text-lg font-semibold text-[#26342E]">Expense Ledger</h3>
              </div>
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E7E5DF] bg-[#F5F3EC]">
                    <th className="bistro-eyebrow px-4 py-2.5">Title</th>
                    <th className="bistro-eyebrow px-4 py-2.5">Category</th>
                    <th className="bistro-eyebrow px-4 py-2.5">Date</th>
                    <th className="bistro-eyebrow px-4 py-2.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7E5DF]">
                  {data.expenses.map((exp) => (
                    <tr key={exp.id}>
                      <td className="px-4 py-2.5 font-medium">{exp.title}</td>
                      <td className="px-4 py-2.5 text-xs text-[#718078]">
                        {exp.category} · {exp.paymentMode}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-[#718078]">{exp.expenseDate}</td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-[#26342E]">
                        {formatInr(exp.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3. MENU MANAGER */}
      {section === 'menu' && (
        <div className="space-y-6">
          <form
            onSubmit={handleAddMenu}
            className="bistro-card grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4"
          >
            <input
              required
              type="text"
              placeholder="Dish name"
              value={menuForm.name}
              onChange={(e) => setMenuForm({ ...menuForm, name: e.target.value })}
              className="rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm sm:col-span-2"
            />
            <select
              value={menuForm.category}
              onChange={(e) => setMenuForm({ ...menuForm, category: e.target.value as MenuCategory })}
              className="rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
            >
              <option value="Food">Food</option>
              <option value="Drinks">Drinks</option>
              <option value="Desserts">Desserts</option>
            </select>
            <input
              required
              type="number"
              min={1}
              placeholder="Price (₹)"
              value={menuForm.priceInr}
              onChange={(e) => setMenuForm({ ...menuForm, priceInr: e.target.value })}
              className="rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Subcategory"
              value={menuForm.subcategory}
              onChange={(e) => setMenuForm({ ...menuForm, subcategory: e.target.value })}
              className="rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Description"
              value={menuForm.description}
              onChange={(e) => setMenuForm({ ...menuForm, description: e.target.value })}
              className="rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm sm:col-span-2"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 rounded-[12px] bg-[#47725E] px-4 py-2 text-sm font-semibold text-[#FFFFFF] hover:bg-[#345646]"
            >
              <Plus className="h-4 w-4" />
              Add Dish
            </button>
          </form>

          <div className="bistro-card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E7E5DF] bg-[#F5F3EC]">
                  <th className="bistro-eyebrow px-4 py-3">Dish</th>
                  <th className="bistro-eyebrow px-4 py-3">Category</th>
                  <th className="bistro-eyebrow px-4 py-3 text-right">Price</th>
                  <th className="bistro-eyebrow px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5DF]">
                {data.menu.map((item) => {
                  const thumb = getDishPhotoPresentation(item);
                  return (
                  <tr key={item.id}>
                    <td className="px-4 py-2.5 font-medium">
                      <div className="flex items-center gap-3">
                        <div className="h-9 w-12 shrink-0 overflow-hidden rounded-lg border border-[#E7E5DF]">
                          <img
                            src={thumb.src}
                            alt={item.name}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className={`w-full h-auto min-h-full object-cover ${thumb.className}`}
                          />
                        </div>
                        <span>{item.name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#718078]">
                      {item.category} · {item.subcategory}
                    </td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums text-[#345646]">
                      {formatInr(item.priceInr)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleMenu(item)}
                          className={`rounded-full px-3 py-1 text-xs font-semibold ${
                            item.available
                              ? 'bg-[#E6F4EC] text-[#1E6E46]'
                              : 'bg-[#F6EBE5] text-[#B43F3B]'
                          }`}
                        >
                          {item.available ? 'Available' : 'Paused'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteMenu(item.id)}
                          aria-label={`Delete ${item.name}`}
                          className="rounded-lg p-1.5 text-[#718078] hover:bg-[#F6EBE5] hover:text-[#B43F3B]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. STAFF MANAGER & PASSWORD CONTROL */}
      {section === 'staff' && (
        <div className="space-y-6">
          <form
            onSubmit={handleAddStaff}
            className="bistro-card grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-5"
          >
            <input
              required
              type="text"
              placeholder="Full name"
              value={staffForm.name}
              onChange={(e) => setStaffForm({ ...staffForm, name: e.target.value })}
              className="rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
            />
            <select
              value={staffForm.role}
              onChange={(e) => setStaffForm({ ...staffForm, role: e.target.value as StaffRole })}
              className="rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
            >
              <option value="Waiter">Waiter</option>
              <option value="Chef">Chef</option>
              <option value="Cashier">Cashier</option>
              <option value="Manager">Manager</option>
              {role === 'Owner' && <option value="Owner">Owner</option>}
            </select>
            <input
              type="text"
              placeholder="Shift / Floor"
              value={staffForm.shift}
              onChange={(e) => setStaffForm({ ...staffForm, shift: e.target.value })}
              className="rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
            />
            <input
              required
              type="password"
              minLength={4}
              placeholder="Passcode (4+ chars)"
              value={staffForm.passcode}
              onChange={(e) => setStaffForm({ ...staffForm, passcode: e.target.value })}
              className="rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="rounded-[12px] bg-[#47725E] px-4 py-2 text-sm font-semibold text-[#FFFFFF] hover:bg-[#345646]"
            >
              Add Staff
            </button>
          </form>

          <div className="bistro-card overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7E5DF] px-4 py-3">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[#47725E]" />
                <h3 className="font-display text-base font-semibold text-[#26342E]">
                  Staff Roster &amp; Change Password
                </h3>
              </div>
              <p className="text-xs text-[#718078]">
                {role === 'Owner'
                  ? 'Owner Password Control: updates take effect immediately on Chef, Waiter, Cashier, Manager & Owner login.'
                  : 'Manager Access: contact Owner to update Owner credentials.'}
              </p>
            </div>
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E7E5DF] bg-[#F5F3EC]">
                  <th className="bistro-eyebrow px-4 py-3">Name</th>
                  <th className="bistro-eyebrow px-4 py-3">Role</th>
                  <th className="bistro-eyebrow px-4 py-3">Shift</th>
                  <th className="bistro-eyebrow px-4 py-3">Change Password</th>
                  <th className="bistro-eyebrow px-4 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5DF]">
                {data.staff.map((m) => {
                  const canEditPasscode = role === 'Owner' || m.role !== 'Owner';
                  const isSaving = savingPasswordId === m.id;
                  return (
                    <tr key={m.id}>
                      <td className="px-4 py-3 font-medium">{m.name}</td>
                      <td className="px-4 py-3 text-xs font-semibold text-[#345646]">{m.role}</td>
                      <td className="px-4 py-3 text-xs text-[#718078]">{m.shift}</td>
                      <td className="px-4 py-3">
                        {canEditPasscode ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="password"
                              minLength={4}
                              maxLength={64}
                              placeholder={`New password for ${m.role}`}
                              aria-label={`New password for ${m.name}`}
                              value={passcodeDrafts[m.id] ?? ''}
                              onChange={(e) =>
                                setPasscodeDrafts((prev) => ({ ...prev, [m.id]: e.target.value }))
                              }
                              className="w-44 rounded-[10px] border border-[#E7E5DF] bg-[#FBFAF7] px-2.5 py-1.5 text-xs focus:border-[#47725E] focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => handleUpdateStaffPasscode(m)}
                              className="rounded-[10px] border border-[#47725E] bg-[#47725E] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#345646] disabled:opacity-60"
                            >
                              {isSaving ? 'Saving...' : 'Change Password'}
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-[#718078]">Owner only</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleToggleStaff(m)}
                          className={`rounded-full px-3 py-1 text-xs font-semibold ${
                            m.active ? 'bg-[#E6F4EC] text-[#1E6E46]' : 'bg-[#F6EBE5] text-[#B43F3B]'
                          }`}
                        >
                          {m.active ? 'Active' : 'Disabled'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4B. OWNER PANEL PASSWORDS CONTROL (ALL PANELS INCLUDING OWNER) */}
      {section === 'passwords' && role === 'Owner' && (
        <div className="space-y-5">
          <div className="bistro-card flex flex-wrap items-center justify-between gap-4 p-5">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#26342E]">
                Change Passwords for All Panels (Including Owner)
              </h3>
              <p className="mt-1 text-xs text-[#718078]">
                Update passwords for Owner, Manager, Chef, Cashier, and Waiter panels. Changes take effect immediately across all staff logins.
              </p>
            </div>
            <button
              type="button"
              disabled={savingPanelRole !== null}
              onClick={handleUpdateAllEnteredPanelPasswords}
              className="rounded-[12px] bg-[#47725E] px-4 py-2.5 text-xs font-semibold text-[#FFFFFF] hover:bg-[#345646] disabled:opacity-60"
            >
              {savingPanelRole === 'ALL' ? 'Saving All...' : 'Save All Entered Passwords'}
            </button>
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {PANEL_PASSWORD_ITEMS.map((panel) => {
              const members = data.staff.filter((m) => m.role === panel.role);
              const show = panelShowPassword[panel.role];
              const isSaving = savingPanelRole === panel.role || savingPanelRole === 'ALL';
              return (
                <div key={panel.role} className="bistro-card flex flex-col justify-between gap-4 p-5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="font-display text-base font-semibold text-[#26342E]">{panel.title}</h4>
                      <span className="rounded-full bg-[#E8F0EB] px-2.5 py-0.5 text-[11px] font-semibold text-[#345646]">
                        {panel.role}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#718078]">{panel.description}</p>
                    <p className="mt-2 text-xs text-[#545E58]">
                      Accounts:{' '}
                      <span className="font-medium text-[#26342E]">
                        {members.length > 0 ? members.map((m) => m.name).join(', ') : 'None assigned'}
                      </span>
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    <div className="relative">
                      <input
                        type={show ? 'text' : 'password'}
                        minLength={4}
                        maxLength={64}
                        placeholder={`New ${panel.role} password`}
                        aria-label={`New password for ${panel.role} Panel`}
                        value={panelPasswordDrafts[panel.role]}
                        onChange={(e) =>
                          setPanelPasswordDrafts((prev) => ({ ...prev, [panel.role]: e.target.value }))
                        }
                        className="w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] py-2.5 pl-3.5 pr-10 text-sm text-[#26342E] focus:border-[#47725E] focus:bg-[#FFFFFF] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setPanelShowPassword((prev) => ({ ...prev, [panel.role]: !prev[panel.role] }))
                        }
                        aria-label={show ? `Hide ${panel.role} password` : `Show ${panel.role} password`}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#718078] hover:text-[#26342E]"
                      >
                        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => handleUpdatePanelPassword(panel.role)}
                      className="w-full rounded-[12px] border border-[#47725E] bg-[#47725E] py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-[#345646] disabled:opacity-60"
                    >
                      {savingPanelRole === panel.role
                        ? `Updating ${panel.role}...`
                        : `Update ${panel.role} Password`}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 5. BILLING & HISTORY */}
      {section === 'billing' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {[
                { id: 'all' as const, label: `All History (${data.bills.length})` },
                { id: 'history' as const, label: `Previous Days (${historyBills.length})` },
                { id: 'today' as const, label: `Today · ${currentDateKey} (${todayBills.length})` },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setHistoryFilter(tab.id)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                    historyFilter === tab.id
                      ? 'bg-[#47725E] text-[#FFFFFF]'
                      : 'bg-[#F5F3EC] text-[#718078] hover:text-[#26342E]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <input
              type="search"
              value={billSearch}
              onChange={(e) => setBillSearch(e.target.value)}
              placeholder="Search invoice, guest, or table..."
              className="w-full max-w-xs rounded-[12px] border border-[#E7E5DF] bg-[#FFFFFF] px-4 py-2 text-sm"
            />
          </div>

          <div className="bistro-card overflow-x-auto">
            <div className="border-b border-[#E7E5DF] px-4 py-3">
              <h3 className="font-display text-base font-semibold text-[#26342E]">Bills &amp; GST Invoices History</h3>
            </div>
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E7E5DF] bg-[#F5F3EC]">
                  <th className="bistro-eyebrow px-4 py-3">Invoice</th>
                  <th className="bistro-eyebrow px-4 py-3">Date &amp; Time</th>
                  <th className="bistro-eyebrow px-4 py-3">Table / Guest</th>
                  <th className="bistro-eyebrow px-4 py-3">Payment</th>
                  <th className="bistro-eyebrow px-4 py-3 text-right">Total</th>
                  <th className="bistro-eyebrow px-4 py-3 text-right">Print</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5DF]">
                {filteredBills.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-sm text-[#718078]">
                      No bills found in this view.
                    </td>
                  </tr>
                ) : (
                  filteredBills.map((bill) => (
                    <tr key={bill.id}>
                      <td className="px-4 py-3 text-xs font-semibold">{bill.invoiceNumber}</td>
                      <td className="px-4 py-3 text-xs tabular-nums text-[#718078] whitespace-nowrap">
                        {formatBillDateTime(bill.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#718078]">
                        Table {bill.tableNumber} · {bill.customerName}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {bill.paymentMethod} · {bill.paymentStatus}
                      </td>
                      <td className="px-4 py-3 text-right font-bold tabular-nums text-[#345646]">
                        {formatInr(bill.totalAmount)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setInvoiceBill(bill)}
                          className="inline-flex items-center gap-1 rounded-full border border-[#E7E5DF] bg-[#FFFFFF] px-3 py-1 text-xs font-semibold hover:border-[#47725E]"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          Invoice
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="bistro-card overflow-x-auto">
            <div className="border-b border-[#E7E5DF] px-4 py-3">
              <h3 className="font-display text-base font-semibold text-[#26342E]">Orders Archive ({filteredHistoryOrders.length})</h3>
            </div>
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E7E5DF] bg-[#F5F3EC]">
                  <th className="bistro-eyebrow px-4 py-3">KOT</th>
                  <th className="bistro-eyebrow px-4 py-3">Date &amp; Time</th>
                  <th className="bistro-eyebrow px-4 py-3">Table</th>
                  <th className="bistro-eyebrow px-4 py-3">Items</th>
                  <th className="bistro-eyebrow px-4 py-3">Status</th>
                  <th className="bistro-eyebrow px-4 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5DF]">
                {filteredHistoryOrders.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-sm text-[#718078]">
                      No archived orders found in this view.
                    </td>
                  </tr>
                ) : (
                  filteredHistoryOrders.map((ord) => (
                    <tr key={ord.id}>
                      <td className="px-4 py-3 text-xs font-semibold">KOT #{ord.id}</td>
                      <td className="px-4 py-3 text-xs tabular-nums text-[#718078] whitespace-nowrap">
                        {formatBillDateTime(ord.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#718078]">Table {ord.tableNumber}</td>
                      <td className="px-4 py-3 text-xs text-[#718078]">
                        {ord.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${getOrderBadgeClass(ord.status)}`}>
                          {ord.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-bold tabular-nums text-[#345646]">
                        {formatInr(ord.totalAmount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 6. INVENTORY */}
      {section === 'inventory' && (
        <div className="space-y-6">
          <form
            onSubmit={handleAddInventory}
            className="bistro-card grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-6"
          >
            <input
              required
              type="text"
              placeholder="Ingredient name"
              value={invForm.name}
              onChange={(e) => setInvForm({ ...invForm, name: e.target.value })}
              className="rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm lg:col-span-2"
            />
            <input
              required
              type="text"
              placeholder="Unit (kg/g/L)"
              value={invForm.unit}
              onChange={(e) => setInvForm({ ...invForm, unit: e.target.value })}
              className="rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
            />
            <input
              required
              type="number"
              step="0.1"
              placeholder="Qty"
              value={invForm.quantity}
              onChange={(e) => setInvForm({ ...invForm, quantity: e.target.value })}
              className="rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
            />
            <input
              required
              type="number"
              step="0.1"
              placeholder="Min Alert"
              value={invForm.minThreshold}
              onChange={(e) => setInvForm({ ...invForm, minThreshold: e.target.value })}
              className="rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="rounded-[12px] bg-[#47725E] px-4 py-2 text-sm font-semibold text-[#FFFFFF] hover:bg-[#345646]"
            >
              Add Item
            </button>
          </form>

          <div className="bistro-card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E7E5DF] bg-[#F5F3EC]">
                  <th className="bistro-eyebrow px-4 py-3">Ingredient</th>
                  <th className="bistro-eyebrow px-4 py-3">Supplier</th>
                  <th className="bistro-eyebrow px-4 py-3 text-right">On Hand</th>
                  <th className="bistro-eyebrow px-4 py-3 text-right">Min</th>
                  <th className="bistro-eyebrow px-4 py-3 text-right">Adjust</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5DF]">
                {data.inventory.map((item) => {
                  const isLow = item.quantity <= item.minThreshold;
                  return (
                    <tr key={item.id}>
                      <td className="px-4 py-3 font-medium">
                        {item.name}
                        {isLow && (
                          <span className="ml-2 rounded-full bg-[#F6EBE5] px-2 py-0.5 text-[10px] font-semibold text-[#B43F3B]">
                            Low Stock
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#718078]">{item.supplier}</td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">
                        {item.quantity} {item.unit}
                      </td>
                      <td className="px-4 py-3 text-right text-xs tabular-nums text-[#718078]">
                        {item.minThreshold} {item.unit}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleAdjustInventory(item, -1)}
                            className="rounded-full border border-[#E7E5DF] px-2.5 py-1 text-xs font-semibold hover:bg-[#F6EBE5]"
                          >
                            -1
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAdjustInventory(item, 1)}
                            className="rounded-full border border-[#E7E5DF] px-2.5 py-1 text-xs font-semibold hover:bg-[#E8F0EB]"
                          >
                            +1
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 7. CUSTOMERS CRM */}
      {section === 'customers' && (
        <div className="space-y-6">
          <form
            onSubmit={handleAddCustomer}
            className="bistro-card grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4"
          >
            <input
              required
              type="text"
              placeholder="Guest name"
              value={customerForm.name}
              onChange={(e) => setCustomerForm({ ...customerForm, name: e.target.value })}
              className="rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Phone"
              value={customerForm.phone}
              onChange={(e) => setCustomerForm({ ...customerForm, phone: e.target.value })}
              className="rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Dietary / preference notes"
              value={customerForm.notes}
              onChange={(e) => setCustomerForm({ ...customerForm, notes: e.target.value })}
              className="rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="rounded-[12px] bg-[#47725E] px-4 py-2 text-sm font-semibold text-[#FFFFFF] hover:bg-[#345646]"
            >
              Save Guest
            </button>
          </form>

          <div className="bistro-card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E7E5DF] bg-[#F5F3EC]">
                  <th className="bistro-eyebrow px-4 py-3">Guest</th>
                  <th className="bistro-eyebrow px-4 py-3">Contact</th>
                  <th className="bistro-eyebrow px-4 py-3">Notes</th>
                  <th className="bistro-eyebrow px-4 py-3 text-right">Visits</th>
                  <th className="bistro-eyebrow px-4 py-3 text-right">Total Spent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5DF]">
                {data.customers.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-3 font-medium">{c.name}</td>
                    <td className="px-4 py-3 text-xs text-[#718078]">
                      {c.phone || c.email || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#718078]">{c.notes || '—'}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{c.visits}</td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums text-[#345646]">
                      {formatInr(c.totalSpent)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 8. TABLES & RESERVATIONS */}
      {section === 'tables' && (
        <div className="space-y-6">
          <div className="bistro-card p-5">
            <h3 className="font-display text-lg font-semibold text-[#26342E]">
              12-Table Floor Layout
            </h3>
            <div className="mt-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {data.tables.map((t) => (
                <div key={t.tableNumber} className="rounded-[14px] border border-[#E7E5DF] bg-[#F5F3EC] p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="font-display font-semibold">Table {t.tableNumber}</span>
                    <span className="text-xs text-[#718078]">{t.seats} seats</span>
                  </div>
                  <select
                    value={t.status}
                    onChange={async (e) => {
                      await apiRequest(`/api/tables/${t.tableNumber}`, {
                        method: 'PATCH',
                        token,
                        body: { status: e.target.value },
                      });
                      await loadAll();
                    }}
                    className="mt-2.5 w-full rounded-[10px] border border-[#E7E5DF] bg-[#FFFFFF] px-2.5 py-1.5 text-xs font-medium"
                  >
                    <option value="Available">Available</option>
                    <option value="Occupied">Occupied</option>
                    <option value="Billing">Billing</option>
                    <option value="Reserved">Reserved</option>
                  </select>
                </div>
              ))}
            </div>
          </div>

          <form
            onSubmit={handleAddReservation}
            className="bistro-card grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-5"
          >
            <input
              required
              type="text"
              placeholder="Guest name"
              value={resForm.customerName}
              onChange={(e) => setResForm({ ...resForm, customerName: e.target.value })}
              className="rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Phone"
              value={resForm.customerPhone}
              onChange={(e) => setResForm({ ...resForm, customerPhone: e.target.value })}
              className="rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="YYYY-MM-DD HH:MM"
              value={resForm.reservationTime}
              onChange={(e) => setResForm({ ...resForm, reservationTime: e.target.value })}
              className="rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
            />
            <select
              value={resForm.tableNumber}
              onChange={(e) => setResForm({ ...resForm, tableNumber: e.target.value })}
              className="rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
            >
              {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  Table {n}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="rounded-[12px] bg-[#47725E] px-4 py-2 text-sm font-semibold text-[#FFFFFF] hover:bg-[#345646]"
            >
              Book Table
            </button>
          </form>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="bistro-card p-5">
              <h3 className="font-display text-lg font-semibold text-[#26342E]">Reservations</h3>
              <div className="mt-3 space-y-2.5">
                {data.reservations.map((r) => (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7E5DF] pb-2.5 text-xs last:border-none"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#26342E]">
                        {r.customerName} ({r.partySize} pax · Table {r.tableNumber ?? 'Any'})
                      </p>
                      <p className="text-[#718078]">
                        {r.reservationTime} · {r.status}
                      </p>
                    </div>
                    {r.status === 'Confirmed' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/admin/reservations/${r.id}`, {
                            method: 'PATCH',
                            token,
                            body: { status: 'Seated' },
                          });
                          await loadAll();
                        }}
                        className="rounded-full bg-[#E8F0EB] px-3 py-1 font-semibold text-[#345646]"
                      >
                        Seat
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="bistro-card p-5">
              <h3 className="font-display text-lg font-semibold text-[#26342E]">Event Inquiries</h3>
              {data.events.length === 0 ? (
                <p className="mt-3 text-xs text-[#718078]">No event inquiries yet.</p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {data.events.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7E5DF] pb-2.5 text-xs last:border-none"
                    >
                      <div>
                        <p className="font-semibold text-[#26342E]">
                          {ev.eventType} · {ev.customerName}
                        </p>
                        <p className="text-[#718078]">
                          {ev.guestCount} guests · {ev.eventDate || 'TBD'} · {ev.status}
                        </p>
                      </div>
                      <select
                        value={ev.status}
                        onChange={async (e) => {
                          await apiRequest(`/api/admin/events/${ev.id}`, {
                            method: 'PATCH',
                            token,
                            body: { status: e.target.value },
                          });
                          await loadAll();
                        }}
                        className="rounded-[10px] border border-[#E7E5DF] bg-[#FBFAF7] px-2.5 py-1 text-xs"
                      >
                        <option value="New">New</option>
                        <option value="Contacted">Contacted</option>
                        <option value="Booked">Booked</option>
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 9. SETTINGS */}
      {section === 'settings' && (
        <div className="space-y-6">
          {role === 'Owner' && (
            <div className="bistro-card flex flex-wrap items-center justify-between gap-4 p-6">
              <div>
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-[#47725E]" />
                  <h3 className="font-display text-lg font-semibold text-[#26342E]">
                    All Panel Passwords (Owner, Manager, Chef, Cashier &amp; Waiter)
                  </h3>
                </div>
                <p className="mt-1 text-xs text-[#718078]">
                  Change your own Owner Panel password or any other panel&apos;s login password in one place.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSection('passwords')}
                className="inline-flex items-center gap-2 rounded-[12px] bg-[#47725E] px-5 py-2.5 text-sm font-semibold text-[#FFFFFF] hover:bg-[#345646]"
              >
                <KeyRound className="h-4 w-4" />
                Manage Panel Passwords
              </button>
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
          <form onSubmit={handleSaveSettings} className="bistro-card space-y-4 p-6">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#26342E]">
                Petpooja POS &amp; Bistro Settings
              </h3>
              <p className="mt-1 text-xs text-[#718078]">
                API credentials are stored server-side and masked after saving.
              </p>
            </div>

            <div>
              <label className="bistro-eyebrow block">
                Petpooja API Key {settingsState.petpoojaConfigured ? `(Saved: ${settingsState.petpoojaMaskedKey})` : ''}
              </label>
              <input
                type="password"
                value={petpoojaInput}
                onChange={(e) => setPetpoojaInput(e.target.value)}
                placeholder="Enter new Petpooja API key to update"
                className="mt-1 w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="bistro-eyebrow block">GSTIN</label>
              <input
                type="text"
                value={settingsState.gstNumber}
                onChange={(e) => setSettingsState({ ...settingsState, gstNumber: e.target.value })}
                className="mt-1 w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="bistro-eyebrow block">Bistro Tagline</label>
              <input
                type="text"
                value={settingsState.cafeTagline}
                onChange={(e) => setSettingsState({ ...settingsState, cafeTagline: e.target.value })}
                className="mt-1 w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm"
              />
            </div>

            <button
              type="submit"
              className="rounded-[12px] bg-[#47725E] px-5 py-2.5 text-sm font-semibold text-[#FFFFFF] hover:bg-[#345646]"
            >
              Save Settings
            </button>
          </form>

          <div className="bistro-card flex flex-col justify-between p-6">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#26342E]">
                Table QR Code Generator
              </h3>
              <p className="mt-1 text-sm text-[#718078]">
                Generate and download crisp PNG QR codes for Tables 1–12 linking directly to each table&apos;s walk-in menu.
              </p>
              <p className="mt-4 text-xs text-[#718078]">
                Active Persistence Mode:{' '}
                <span className="font-semibold text-[#345646]">{settingsState.databaseMode}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="mt-6 inline-flex items-center justify-center gap-2 rounded-[12px] bg-[#47725E] px-5 py-3 text-sm font-semibold text-[#FFFFFF] hover:bg-[#345646]"
            >
              <QrCode className="h-4 w-4" />
              Open QR PNG Generator
            </button>
          </div>
          </div>
        </div>
      )}

      </div>

      <GstInvoiceModal
        bill={invoiceBill}
        gstNumber={settingsState.gstNumber}
        onClose={() => setInvoiceBill(null)}
      />
      <QrGeneratorModal open={qrOpen} onClose={() => setQrOpen(false)} />
    </>
  );
}
