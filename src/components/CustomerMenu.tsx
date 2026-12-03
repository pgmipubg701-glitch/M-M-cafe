import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CalendarDays,
  Check,
  Minus,
  Plus,
  QrCode,
  Receipt,
  Search,
  Sparkles,
  Utensils,
  X,
} from 'lucide-react';
import type { DishBadge, KitchenOrder, MenuCategory, MenuItem } from '../types.ts';
import { FULL_215_MENU } from '../data/menuCatalog.ts';
import { getDishFallbackSvgUrl, getDishPhotoPresentation } from '../lib/dishArtwork.ts';
import { apiRequest, formatInr, formatTimeShort } from '../lib/api.ts';
import { useRealtimeSync } from '../lib/realtime.ts';
import { QrGeneratorModal } from './QrGeneratorModal.tsx';
import { LegalModals } from './LegalModals.tsx';
import type { LegalModalType } from './LegalModals.tsx';

interface CustomerMenuProps {
  onOpenStaffPortal: () => void;
}

interface TrayItem {
  menuItem: MenuItem;
  quantity: number;
}

const CATEGORY_TABS: Array<'All' | MenuCategory> = ['All', 'Food', 'Drinks', 'Desserts'];

const EVENT_INQUIRY_CARDS = [
  {
    type: 'Private Dining & Anniversaries',
    capacity: '8–24 Guests',
    description: 'Candlelit courtyard seating with a five-course pure-vegetarian tasting menu and floral table styling.',
  },
  {
    type: 'Corporate Luncheons',
    capacity: '12–40 Guests',
    description: 'Quiet daytime dining with curated thali or plated European courses, artisanal cold brews, and AV support.',
  },
  {
    type: 'Birthday & Milestone Gatherings',
    capacity: '10–35 Guests',
    description: 'Custom eggless patisserie centerpiece cakes, botanical mocktail bar, and dedicated floor service.',
  },
  {
    type: 'Bridal & Baby Showers',
    capacity: '15–45 Guests',
    description: 'Sunlit afternoon high-tea service with savory tartines, saffron chai, and pistachio tiramisu.',
  },
  {
    type: 'Curated Tasting Evenings',
    capacity: '6–16 Guests',
    description: 'Chef-hosted seasonal harvest dinner highlighting heirloom grains, wild mushrooms, and Jain options.',
  },
];

function getBadgeClasses(tag: DishBadge): string {
  if (tag === 'Hot Sale') return 'bg-[#F6EBE5] text-[#B43F3B]';
  if (tag === 'Must Try') return 'bg-[#F9F1E4] text-[#C38B42]';
  return 'bg-[#E8F0EB] text-[#345646]';
}

function getOrderBadgeClasses(status: KitchenOrder['status']): string {
  if (status === 'New') return 'bg-[#FEF7DC] text-[#8C6200]';
  if (status === 'Preparing') return 'bg-[#E5F0FC] text-[#19569B]';
  if (status === 'Ready') return 'bg-[#E6F4EC] text-[#1E6E46]';
  return 'bg-[#EDEAE3] text-[#545E58]';
}

function VegMark() {
  return (
    <span
      title="100% Pure Vegetarian"
      className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border border-[#1E7E45] bg-white"
    >
      <span className="h-[7px] w-[7px] rounded-full bg-[#1E7E45]" />
    </span>
  );
}

function DishPlateVisual({ item }: { item: MenuItem }) {
  const [imgError, setImgError] = useState(false);
  const presentation = getDishPhotoPresentation(item);
  const src = imgError ? getDishFallbackSvgUrl(item) : presentation.src;

  return (
    <div className="h-full w-full overflow-hidden transition-transform duration-300 group-hover:scale-[1.04]">
      <img
        src={src}
        alt={item.name}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => {
          if (!imgError) setImgError(true);
        }}
        className={`w-full h-auto min-h-full object-cover ${imgError ? '' : presentation.className}`}
      />
    </div>
  );
}

export function CustomerMenu({ onOpenStaffPortal }: CustomerMenuProps) {
  const hasUrlTable = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    const t = Number(params.get('table'));
    return Number.isInteger(t) && t >= 1 && t <= 12;
  }, []);

  const initialTable = useMemo(() => {
    if (typeof window === 'undefined') return 1;
    const params = new URLSearchParams(window.location.search);
    const t = Number(params.get('table'));
    return Number.isInteger(t) && t >= 1 && t <= 12 ? t : 1;
  }, []);

  // Initialize directly with all 215 items so menu renders immediately even in static/offline fallback
  const [menu, setMenu] = useState<MenuItem[]>(FULL_215_MENU);
  const [selectedTable, setSelectedTable] = useState<number>(initialTable);
  const [tableChosen, setTableChosen] = useState<boolean>(hasUrlTable);
  const [tablePickerOpen, setTablePickerOpen] = useState(false);

  const [activeCategory, setActiveCategory] = useState<'All' | MenuCategory>('All');
  const [activeSubcategory, setActiveSubcategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [tray, setTray] = useState<TrayItem[]>([]);
  const [trayOpen, setTrayOpen] = useState(false);
  const [kitchenNotes, setKitchenNotes] = useState('');
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [tableOrders, setTableOrders] = useState<KitchenOrder[]>([]);

  const [qrOpen, setQrOpen] = useState(false);
  const [legalModal, setLegalModal] = useState<LegalModalType>(null);
  const [eventModalType, setEventModalType] = useState<string | null>(null);
  const [eventForm, setEventForm] = useState({
    customerName: '',
    customerPhone: '',
    customerEmail: '',
    guestCount: '18',
    eventDate: '',
    notes: '',
  });
  const [submittingEvent, setSubmittingEvent] = useState(false);

  const showToast = (kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const fetchMenu = useCallback(async (bypassCache = false) => {
    try {
      const menuRes = await apiRequest<{ items: MenuItem[] }>('/api/menu', {
        allowHttpCache: !bypassCache,
      });
      if (Array.isArray(menuRes.items) && menuRes.items.length > 0) {
        setMenu(menuRes.items);
      }
    } catch {
      // Keep built-in 215-item fallback dataset when backend is unreachable
    }
  }, []);

  const fetchTableOrders = useCallback(async (tableNum: number) => {
    try {
      const ordersRes = await apiRequest<{ orders: KitchenOrder[] }>(`/api/orders/table/${tableNum}`);
      if (Array.isArray(ordersRes.orders)) {
        setTableOrders(ordersRes.orders);
      }
    } catch {
      // Ignore table polling error in static preview mode
    }
  }, []);

  useEffect(() => {
    void fetchMenu(false);
    const menuTimer = window.setInterval(() => {
      void fetchMenu(false);
    }, 60_000);
    return () => window.clearInterval(menuTimer);
  }, [fetchMenu]);

  useEffect(() => {
    void fetchTableOrders(selectedTable);
    const interval = window.setInterval(() => {
      void fetchTableOrders(selectedTable);
    }, 5000);
    return () => window.clearInterval(interval);
  }, [selectedTable, fetchTableOrders]);

  useRealtimeSync({
    channel: 'public',
    tableNumber: selectedTable,
    onEvent: (msg) => {
      if (msg.type === 'menu:updated') {
        void fetchMenu(true);
        return;
      }
      if (
        msg.type === 'order:created' ||
        msg.type === 'order:updated' ||
        msg.type === 'bill:created' ||
        msg.type === 'bill:updated' ||
        msg.type === 'table:updated' ||
        msg.type === 'data:deleted'
      ) {
        void fetchTableOrders(selectedTable);
      }
    },
    onReconnect: () => {
      void fetchMenu(true);
      void fetchTableOrders(selectedTable);
    },
  });

  const subcategories = useMemo(() => {
    const scoped = activeCategory === 'All' ? menu : menu.filter((m) => m.category === activeCategory);
    const unique = Array.from(new Set(scoped.map((m) => m.subcategory)));
    return ['All', ...unique];
  }, [menu, activeCategory]);

  useEffect(() => {
    setActiveSubcategory('All');
  }, [activeCategory]);

  const filteredMenu = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return menu.filter((item) => {
      if (activeCategory !== 'All' && item.category !== activeCategory) return false;
      if (activeSubcategory !== 'All' && item.subcategory !== activeSubcategory) return false;
      if (q) {
        const hay = `${item.name} ${item.subcategory} ${item.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [menu, activeCategory, activeSubcategory, searchQuery]);

  const getItemQty = (menuId: number) => tray.find((t) => t.menuItem.id === menuId)?.quantity ?? 0;

  const updateTrayQty = (item: MenuItem, delta: number) => {
    setTray((prev) => {
      const existing = prev.find((t) => t.menuItem.id === item.id);
      if (!existing && delta > 0) {
        return [...prev, { menuItem: item, quantity: delta }];
      }
      if (!existing) return prev;
      const nextQty = existing.quantity + delta;
      if (nextQty <= 0) return prev.filter((t) => t.menuItem.id !== item.id);
      return prev.map((t) => (t.menuItem.id === item.id ? { ...t, quantity: nextQty } : t));
    });
  };

  const trayItemCount = tray.reduce((acc, t) => acc + t.quantity, 0);
  const traySubtotal = Number(tray.reduce((acc, t) => acc + t.menuItem.priceInr * t.quantity, 0).toFixed(2));
  const trayGst = Number((traySubtotal * 0.05).toFixed(2));
  const trayTotal = Number((traySubtotal + trayGst).toFixed(2));

  const handleSelectTable = (num: number) => {
    setSelectedTable(num);
    setTableChosen(true);
    setTablePickerOpen(false);
  };

  const handleSendOrder = async () => {
    if (tray.length === 0) return;
    if (!privacyAccepted) {
      showToast('err', 'Please accept the Privacy Policy and Terms of Service before sending.');
      return;
    }
    setSubmittingOrder(true);
    try {
      await apiRequest('/api/orders', {
        method: 'POST',
        body: {
          tableNumber: selectedTable,
          items: tray.map((t) => ({ menuItemId: t.menuItem.id, quantity: t.quantity })),
          notes: kitchenNotes,
          privacyAccepted: true,
        },
      });
      setTableChosen(true);
      setTray([]);
      setKitchenNotes('');
      setTrayOpen(false);
      showToast('ok', `Order sent to kitchen for Table ${selectedTable}.`);
      await fetchTableOrders(selectedTable);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to send order.');
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleTableCall = async (callType: 'Waiter' | 'Bill') => {
    try {
      await apiRequest('/api/calls', {
        method: 'POST',
        body: { tableNumber: selectedTable, callType },
      });
      setTableChosen(true);
      showToast(
        'ok',
        callType === 'Waiter'
          ? `Waiter notified for Table ${selectedTable}.`
          : `Bill requested for Table ${selectedTable}. Our floor team is on the way.`
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Could not send request.');
    }
  };

  const handleEventSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventModalType) return;
    setSubmittingEvent(true);
    try {
      await apiRequest('/api/events', {
        method: 'POST',
        body: {
          eventType: eventModalType,
          customerName: eventForm.customerName,
          customerPhone: eventForm.customerPhone,
          customerEmail: eventForm.customerEmail,
          guestCount: Number(eventForm.guestCount) || 12,
          eventDate: eventForm.eventDate,
          notes: eventForm.notes,
        },
      });
      setEventModalType(null);
      setEventForm({
        customerName: '',
        customerPhone: '',
        customerEmail: '',
        guestCount: '18',
        eventDate: '',
        notes: '',
      });
      showToast('ok', 'Event inquiry received. Our bistro manager will reach out shortly.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Could not submit inquiry.');
    } finally {
      setSubmittingEvent(false);
    }
  };

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#FBFAF7] text-[#26342E]">
      {/* Sticky Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#E7E5DF] bg-[#FBFAF7]/95 backdrop-blur-sm">
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <a href="#top" className="flex min-w-0 items-center gap-3">
            <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full bg-[#47725E] font-display text-lg font-semibold text-[#FBFAF7]">
              M
            </span>
            <div className="min-w-0 leading-tight">
              <span className="block truncate font-display text-base font-semibold tracking-tight text-[#26342E] sm:text-lg">
                M&amp;M Restro Cafe
              </span>
              <span className="block truncate text-xs font-medium text-[#47725E]">
                Pure Veg · Open Now
              </span>
            </div>
          </a>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={() => setTablePickerOpen(true)}
              className="rounded-full border border-[#E7E5DF] bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold text-[#26342E] whitespace-nowrap shrink-0 transition-colors hover:border-[#47725E] hover:bg-[#E8F0EB]"
            >
              {tableChosen ? `Table ${selectedTable}` : 'Table?'}
            </button>

            <button
              type="button"
              onClick={() => handleTableCall('Waiter')}
              aria-label="Call Waiter"
              title="Call Waiter"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E8F0EB] text-[#345646] transition-colors hover:bg-[#47725E] hover:text-[#FBFAF7]"
            >
              <Bell className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onOpenStaffPortal}
              className="rounded-full border border-[#E7E5DF] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#26342E] whitespace-nowrap shrink-0 transition-colors hover:border-[#47725E] hover:text-[#345646]"
            >
              Staff
            </button>
          </div>
        </div>
      </header>

      {/* Toast Banner */}
      {toast && (
        <div className="fixed left-4 right-4 top-20 z-50 mx-auto max-w-sm rounded-[16px] border border-[#E7E5DF] bg-[#FFFFFF] px-4 py-3 text-sm text-[#26342E] shadow-[0_12px_35px_rgba(43,57,48,0.08)] sm:left-auto sm:right-4 sm:mx-0">
          <div className="flex items-center gap-2.5">
            {toast.kind === 'ok' ? (
              <Check className="h-4 w-4 shrink-0 text-[#47725E]" />
            ) : (
              <Sparkles className="h-4 w-4 shrink-0 text-[#C38B42]" />
            )}
            <span className="min-w-0 break-words">{toast.text}</span>
          </div>
        </div>
      )}

      <main id="top" className="mx-auto w-full max-w-7xl px-4 pb-32 pt-6 sm:px-6">
        {/* Hero Card (20px radius, #FFFFFF, 1px solid #E7E5DF) */}
        <section className="overflow-hidden rounded-[20px] border border-[#E7E5DF] bg-[#FFFFFF] shadow-[0_12px_35px_rgba(43,57,48,0.08)]">
          <div className="relative h-[172px] w-full overflow-hidden">
            <img
              src="/src/assets/images/hero_bistro_table_1796136319108.jpg"
              alt="M&M Restro Cafe pure-vegetarian dining table"
              referrerPolicy="no-referrer"
              className="w-full h-auto min-h-full object-cover"
            />
            <div
              className="absolute inset-0 flex flex-col justify-end p-5 sm:p-6"
              style={{
                background: 'linear-gradient(to bottom, transparent 10%, rgba(30, 43, 37, 0.8) 100%)',
              }}
            >
              <span className="inline-flex w-fit rounded-full bg-[#E8F0EB]/95 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#345646]">
                THOUGHTFUL PLATES · EASY EVENINGS
              </span>
              <h1 className="mt-2 font-display text-2xl font-semibold leading-tight text-[#FBFAF7] sm:text-3xl">
                The full menu, made for your table.
              </h1>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 sm:px-6">
            <button
              type="button"
              onClick={() => handleTableCall('Waiter')}
              className="inline-flex h-[48px] items-center justify-center gap-2 rounded-[12px] border border-[#E7E5DF] bg-[#FFFFFF] px-3 text-sm font-semibold text-[#26342E] transition-colors hover:border-[#47725E] hover:bg-[#E8F0EB]/60"
            >
              <Bell className="h-4 w-4 shrink-0 text-[#47725E]" />
              Call Waiter
            </button>
            <button
              type="button"
              onClick={() => handleTableCall('Bill')}
              className="inline-flex h-[48px] items-center justify-center gap-2 rounded-[12px] border border-[#E7E5DF] bg-[#FFFFFF] px-3 text-sm font-semibold text-[#26342E] transition-colors hover:border-[#C38B42] hover:bg-[#F9F1E4]/70"
            >
              <Receipt className="h-4 w-4 shrink-0 text-[#C38B42]" />
              Request Bill
            </button>
          </div>
        </section>

        {/* Active Orders Tracker for Selected Table */}
        {tableOrders.length > 0 && (
          <section className="mt-6 rounded-[16px] border border-[#E7E5DF] bg-[#F5F3EC] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="bistro-eyebrow">Table {selectedTable} Live Progress</p>
                <h2 className="mt-0.5 font-display text-lg font-semibold text-[#26342E]">
                  Your Kitchen Orders
                </h2>
              </div>
              <span className="text-xs font-semibold tabular-nums text-[#345646]">
                {tableOrders.length} active {tableOrders.length === 1 ? 'order' : 'orders'}
              </span>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {tableOrders.map((order) => (
                <div
                  key={order.id}
                  className="rounded-[16px] border border-[#E7E5DF] bg-[#FFFFFF] p-4 shadow-[0_12px_35px_rgba(43,57,48,0.08)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#26342E]">
                      KOT #{order.id} · {formatTimeShort(order.createdAt)}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${getOrderBadgeClasses(
                        order.status
                      )}`}
                    >
                      {order.status}
                    </span>
                  </div>
                  <ul className="mt-2.5 space-y-1 text-sm text-[#26342E]">
                    {order.items.map((it, idx) => (
                      <li key={idx} className="flex flex-wrap justify-between gap-2">
                        <span className="min-w-0 break-words">
                          {it.quantity}× {it.name}
                        </span>
                        <span className="shrink-0 tabular-nums text-[#718078]">
                          {formatInr(it.priceInr * it.quantity)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-3 flex flex-wrap justify-between gap-2 border-t border-[#E7E5DF] pt-2 text-xs font-semibold text-[#345646]">
                    <span>Total incl. 5% GST</span>
                    <span className="tabular-nums">{formatInr(order.totalAmount)}</span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Search + Category Pills + Subcategory Pills */}
        <section id="menu" className="mt-7 space-y-3.5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#718078]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search 215 pure-veg dishes, mocktails, dosas, paneer, desserts..."
                className="w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] py-3 pl-10 pr-4 text-sm text-[#26342E] placeholder:text-[#718078] focus:border-[#47725E] focus:bg-[#FFFFFF] focus:outline-none"
              />
            </div>
            <span className="bistro-eyebrow shrink-0 tabular-nums">
              Showing {filteredMenu.length} of {menu.length} Dishes
            </span>
          </div>

          {/* Category pill row */}
          <div className="flex flex-wrap items-center gap-2">
            {CATEGORY_TABS.map((cat) => {
              const count =
                cat === 'All' ? menu.length : menu.filter((m) => m.category === cat).length;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveCategory(cat)}
                  className={`rounded-full px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    activeCategory === cat
                      ? 'bg-[#47725E] text-[#FFFFFF]'
                      : 'border border-[#E7E5DF] bg-[#FFFFFF] text-[#26342E] hover:border-[#47725E] hover:text-[#345646]'
                  }`}
                >
                  {cat} ({count})
                </button>
              );
            })}
          </div>

          {/* Subcategory pill row */}
          <div className="flex flex-wrap items-center gap-2">
            {subcategories.map((sub) => (
              <button
                key={sub}
                type="button"
                onClick={() => setActiveSubcategory(sub)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  activeSubcategory === sub
                    ? 'bg-[#E8F0EB] font-semibold text-[#345646]'
                    : 'bg-[#F5F3EC] text-[#718078] hover:text-[#26342E]'
                }`}
              >
                {sub}
              </button>
            ))}
          </div>

          {/* Responsive Dish Grid: 1 col mobile, 2 cols tablet portrait, 3-4 cols desktop */}
          {filteredMenu.length === 0 ? (
            <div className="bistro-card mt-4 p-10 text-center">
              <Utensils className="mx-auto h-7 w-7 text-[#718078]" />
              <p className="mt-3 font-display text-lg font-semibold text-[#26342E]">
                No dishes match your filter
              </p>
              <p className="mt-1 text-sm text-[#718078]">
                Try clearing your search or switching back to All categories.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 pt-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {filteredMenu.map((item) => {
                const qty = getItemQty(item.id);
                const badge = item.badge ?? null;

                return (
                  <article
                    key={item.id}
                    className="bistro-card group flex min-w-0 flex-col overflow-hidden transition-transform duration-200 hover:-translate-y-0.5"
                  >
                    {/* 132px top image/visual with top-left badge pill */}
                    <div className="relative h-[132px] w-full overflow-hidden border-b border-[#E7E5DF]">
                      <DishPlateVisual item={item} />
                      {badge && (
                        <span
                          className={`absolute left-2.5 top-2.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${getBadgeClasses(
                            badge
                          )}`}
                        >
                          {badge}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-1 flex-col justify-between p-4">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <VegMark />
                          <span className="bistro-eyebrow truncate">{item.subcategory}</span>
                        </div>
                        <h3 className="mt-1.5 font-display text-base font-semibold leading-snug text-[#26342E] break-words">
                          {item.name}
                        </h3>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-2">
                        <span className="text-base font-bold tabular-nums text-[#345646]">
                          {formatInr(item.priceInr)}
                        </span>

                        {qty === 0 ? (
                          <button
                            type="button"
                            onClick={() => updateTrayQty(item, 1)}
                            className="inline-flex items-center gap-1 rounded-full bg-[#47725E] px-3.5 py-1.5 text-xs font-semibold text-[#FFFFFF] transition-colors hover:bg-[#345646]"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add
                          </button>
                        ) : (
                          <div className="inline-flex items-center gap-2 rounded-full bg-[#E8F0EB] px-2 py-1 text-[#345646]">
                            <button
                              type="button"
                              onClick={() => updateTrayQty(item, -1)}
                              aria-label={`Remove one ${item.name}`}
                              className="rounded-full p-1 transition-colors hover:bg-[#FFFFFF]"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="min-w-[1.1rem] text-center text-xs font-bold tabular-nums">
                              {qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateTrayQty(item, 1)}
                              aria-label={`Add one more ${item.name}`}
                              className="rounded-full p-1 transition-colors hover:bg-[#FFFFFF]"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Horizontal "Host your evening at M&M" Event Inquiry cards */}
        <section id="events" className="mt-12">
          <div className="mb-4">
            <p className="bistro-eyebrow">Private Gatherings</p>
            <h2 className="mt-1 font-display text-2xl font-semibold text-[#26342E]">
              Host your evening at M&amp;M
            </h2>
          </div>

          <div className="flex w-full max-w-full gap-4 overflow-x-auto pb-2 snap-x">
            {EVENT_INQUIRY_CARDS.map((card) => (
              <div
                key={card.type}
                className="bistro-card flex w-[260px] shrink-0 snap-start flex-col justify-between p-5 sm:w-[275px]"
              >
                <div>
                  <span className="inline-block rounded-full bg-[#F9F1E4] px-2.5 py-0.5 text-[11px] font-semibold text-[#C38B42]">
                    {card.capacity}
                  </span>
                  <h3 className="mt-2.5 font-display text-lg font-semibold leading-snug text-[#26342E]">
                    {card.type}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-[#718078]">
                    {card.description}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEventModalType(card.type)}
                  className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] py-2.5 text-xs font-semibold text-[#345646] transition-colors hover:border-[#47725E] hover:bg-[#E8F0EB]"
                >
                  <CalendarDays className="h-3.5 w-3.5" />
                  Inquire Now
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Warm #F5F3EC "Guest Tools & Privacy" footer card */}
        <footer className="mt-10 rounded-[16px] border border-[#E7E5DF] bg-[#F5F3EC] p-6">
          <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
            <div>
              <p className="bistro-eyebrow">Guest Tools &amp; Privacy</p>
              <p className="mt-1 text-sm text-[#26342E]">
                Walk-in QR dining for Tables 1–12 · No phone number required for table orders.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setQrOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#E7E5DF] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#26342E] hover:border-[#47725E]"
              >
                <QrCode className="h-3.5 w-3.5 text-[#47725E]" />
                Table QR
              </button>
              <button
                type="button"
                onClick={() => setLegalModal('delete')}
                className="rounded-full border border-[#E7E5DF] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#B43F3B] hover:bg-[#F6EBE5]"
              >
                Delete My Data
              </button>
              <button
                type="button"
                onClick={() => setLegalModal('privacy')}
                className="rounded-full border border-[#E7E5DF] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#26342E] hover:border-[#47725E]"
              >
                Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => setLegalModal('terms')}
                className="rounded-full border border-[#E7E5DF] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#26342E] hover:border-[#47725E]"
              >
                Terms of Service
              </button>
            </div>
          </div>
        </footer>
      </main>

      {/* Floating Bottom Cart Bar (#47725E, top corners 20px rounded) */}
      {trayItemCount > 0 && !trayOpen && (
        <div className="fixed bottom-0 left-0 right-0 z-40 mx-auto w-full max-w-3xl px-2 sm:px-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-t-[20px] bg-[#47725E] px-4 py-3.5 text-[#FBFAF7] shadow-[0_12px_35px_rgba(43,57,48,0.2)] sm:px-5">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-[#E8F0EB] tabular-nums">
                {trayItemCount} {trayItemCount === 1 ? 'item' : 'items'} · {tableChosen ? `Table ${selectedTable}` : 'Select table'}
              </p>
              <p className="text-sm font-bold tabular-nums">
                {formatInr(traySubtotal)} + 5% GST = {formatInr(trayTotal)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setTrayOpen(true)}
              className="rounded-full bg-[#FBFAF7] px-5 py-2.5 text-xs font-bold text-[#345646] whitespace-nowrap shrink-0 transition-colors hover:bg-[#E8F0EB]"
            >
              Review Order
            </button>
          </div>
        </div>
      )}

      {/* Table Selector Modal */}
      {tablePickerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#26342E]/40 p-4 backdrop-blur-[2px]">
          <div className="bistro-card w-full max-w-sm p-6">
            <div className="flex items-start justify-between gap-3 border-b border-[#E7E5DF] pb-3">
              <div className="min-w-0">
                <p className="bistro-eyebrow">Walk-In Dining</p>
                <h3 className="mt-1 font-display text-xl font-semibold text-[#26342E]">
                  Select Your Table
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTablePickerOpen(false)}
                className="shrink-0 rounded-lg p-1.5 text-[#718078] hover:bg-[#F5F3EC]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 grid grid-cols-4 gap-2">
              {Array.from({ length: 12 }, (_, i) => i + 1).map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => handleSelectTable(num)}
                  className={`rounded-[12px] border py-3 text-sm font-semibold tabular-nums transition-colors ${
                    selectedTable === num && tableChosen
                      ? 'border-[#47725E] bg-[#47725E] text-[#FFFFFF]'
                      : 'border-[#E7E5DF] bg-[#FBFAF7] text-[#26342E] hover:border-[#47725E] hover:bg-[#E8F0EB]'
                  }`}
                >
                  T{num}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Slide-Over Review Order Drawer */}
      {trayOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#26342E]/40 backdrop-blur-[2px]">
          <div className="flex h-full w-full max-w-md flex-col border-l border-[#E7E5DF] bg-[#FBFAF7] shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E7E5DF] bg-[#FFFFFF] px-5 py-4 sm:px-6">
              <div className="min-w-0">
                <p className="bistro-eyebrow">Walk-in QR Order</p>
                <h3 className="font-display text-2xl font-semibold text-[#26342E]">Review Order</h3>
              </div>
              <button
                type="button"
                onClick={() => setTrayOpen(false)}
                aria-label="Close tray"
                className="shrink-0 rounded-lg p-2 text-[#718078] hover:bg-[#F5F3EC] hover:text-[#26342E]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6">
              <div>
                <label className="bistro-eyebrow block">
                  Select Your Table (Tables 1–12)
                </label>
                <div className="mt-2 grid grid-cols-4 gap-1.5 sm:grid-cols-6">
                  {Array.from({ length: 12 }, (_, idx) => idx + 1).map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => handleSelectTable(num)}
                      className={`rounded-[10px] border py-2 text-xs font-semibold tabular-nums transition-colors ${
                        selectedTable === num
                          ? 'border-[#47725E] bg-[#47725E] text-[#FFFFFF]'
                          : 'border-[#E7E5DF] bg-[#FFFFFF] text-[#26342E] hover:bg-[#E8F0EB]'
                      }`}
                    >
                      T{num}
                    </button>
                  ))}
                </div>
              </div>

              {tray.length === 0 ? (
                <div className="bistro-card mt-8 p-8 text-center">
                  <p className="font-display text-lg font-semibold text-[#26342E]">Your tray is empty</p>
                  <p className="mt-1 text-xs text-[#718078]">
                    Add pure-vegetarian dishes, coffees, or desserts from the menu.
                  </p>
                </div>
              ) : (
                <div className="mt-6 space-y-3">
                  {tray.map(({ menuItem, quantity }) => (
                    <div
                      key={menuItem.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#E7E5DF] bg-[#FFFFFF] p-3.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <VegMark />
                          <p className="truncate text-sm font-semibold text-[#26342E]">{menuItem.name}</p>
                        </div>
                        <p className="mt-0.5 pl-6 text-xs font-medium tabular-nums text-[#718078]">
                          {formatInr(menuItem.priceInr)} each
                        </p>
                      </div>
                      <div className="inline-flex items-center gap-2 rounded-full bg-[#E8F0EB] px-2 py-1 text-[#345646]">
                        <button
                          type="button"
                          onClick={() => updateTrayQty(menuItem, -1)}
                          className="rounded-full p-1 hover:bg-[#FFFFFF]"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-5 text-center text-xs font-bold tabular-nums">
                          {quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateTrayQty(menuItem, 1)}
                          className="rounded-full p-1 hover:bg-[#FFFFFF]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}

                  <div className="pt-2">
                    <label htmlFor="kitchen-notes" className="bistro-eyebrow block">
                      Kitchen Preferences (e.g. Jain, less spice)
                    </label>
                    <textarea
                      id="kitchen-notes"
                      rows={2}
                      value={kitchenNotes}
                      onChange={(e) => setKitchenNotes(e.target.value)}
                      placeholder="Optional cooking notes..."
                      className="mt-1.5 w-full rounded-[12px] border border-[#E7E5DF] bg-[#FFFFFF] px-3 py-2 text-sm text-[#26342E] focus:border-[#47725E] focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="border-t border-[#E7E5DF] bg-[#FFFFFF] px-6 py-5">
              <div className="space-y-1.5 text-sm">
                <div className="flex justify-between text-[#718078]">
                  <span>Subtotal</span>
                  <span className="font-semibold tabular-nums text-[#26342E]">{formatInr(traySubtotal)}</span>
                </div>
                <div className="flex justify-between text-[#718078]">
                  <span>GST (5%)</span>
                  <span className="font-semibold tabular-nums text-[#26342E]">{formatInr(trayGst)}</span>
                </div>
                <div className="flex justify-between border-t border-[#E7E5DF] pt-2 text-base font-bold text-[#345646]">
                  <span>Total (Table {selectedTable})</span>
                  <span className="tabular-nums">{formatInr(trayTotal)}</span>
                </div>
              </div>

              <label className="mt-4 flex cursor-pointer items-start gap-2.5 text-xs text-[#718078]">
                <input
                  type="checkbox"
                  checked={privacyAccepted}
                  onChange={(e) => setPrivacyAccepted(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[#E7E5DF] accent-[#47725E]"
                />
                <span>
                  I agree to the{' '}
                  <button
                    type="button"
                    onClick={() => setLegalModal('privacy')}
                    className="font-semibold text-[#345646] underline"
                  >
                    Privacy Policy
                  </button>{' '}
                  and{' '}
                  <button
                    type="button"
                    onClick={() => setLegalModal('terms')}
                    className="font-semibold text-[#345646] underline"
                  >
                    Terms of Service
                  </button>
                  .
                </span>
              </label>

              <button
                type="button"
                disabled={tray.length === 0 || submittingOrder}
                onClick={handleSendOrder}
                className="mt-4 w-full rounded-[12px] bg-[#47725E] py-3.5 text-sm font-semibold text-[#FBFAF7] transition-colors hover:bg-[#345646] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submittingOrder ? 'Sending to Kitchen...' : 'Send Order to Kitchen'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Event Inquiry Modal */}
      {eventModalType && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#26342E]/40 p-4 backdrop-blur-[2px]">
          <div className="bistro-card max-h-[92vh] w-full max-w-md overflow-y-auto p-6">
            <div className="flex items-start justify-between gap-3 border-b border-[#E7E5DF] pb-4">
              <div className="min-w-0">
                <p className="bistro-eyebrow">Private Event Request</p>
                <h3 className="mt-1 font-display text-xl font-semibold text-[#26342E]">
                  {eventModalType}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEventModalType(null)}
                className="shrink-0 rounded-lg p-2 text-[#718078] hover:bg-[#F5F3EC]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleEventSubmit} className="mt-4 space-y-3.5">
              <div>
                <label className="bistro-eyebrow block">Your Name</label>
                <input
                  required
                  type="text"
                  value={eventForm.customerName}
                  onChange={(e) => setEventForm({ ...eventForm, customerName: e.target.value })}
                  className="mt-1 w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm focus:border-[#47725E] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="bistro-eyebrow block">Phone</label>
                  <input
                    type="text"
                    value={eventForm.customerPhone}
                    onChange={(e) => setEventForm({ ...eventForm, customerPhone: e.target.value })}
                    className="mt-1 w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm focus:border-[#47725E] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="bistro-eyebrow block">Email</label>
                  <input
                    type="email"
                    value={eventForm.customerEmail}
                    onChange={(e) => setEventForm({ ...eventForm, customerEmail: e.target.value })}
                    className="mt-1 w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm focus:border-[#47725E] focus:outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="bistro-eyebrow block">Guest Count</label>
                  <input
                    type="number"
                    min={2}
                    max={300}
                    value={eventForm.guestCount}
                    onChange={(e) => setEventForm({ ...eventForm, guestCount: e.target.value })}
                    className="mt-1 w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm focus:border-[#47725E] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="bistro-eyebrow block">Preferred Date</label>
                  <input
                    type="date"
                    value={eventForm.eventDate}
                    onChange={(e) => setEventForm({ ...eventForm, eventDate: e.target.value })}
                    className="mt-1 w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm focus:border-[#47725E] focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="bistro-eyebrow block">Menu / Decor Notes</label>
                <textarea
                  rows={2}
                  value={eventForm.notes}
                  onChange={(e) => setEventForm({ ...eventForm, notes: e.target.value })}
                  className="mt-1 w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm focus:border-[#47725E] focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEventModalType(null)}
                  className="rounded-full border border-[#E7E5DF] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#26342E]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingEvent}
                  className="rounded-full bg-[#47725E] px-5 py-2 text-xs font-semibold text-[#FBFAF7] hover:bg-[#345646] disabled:opacity-50"
                >
                  {submittingEvent ? 'Sending...' : 'Submit Inquiry'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <QrGeneratorModal open={qrOpen} initialTable={selectedTable} onClose={() => setQrOpen(false)} />
      <LegalModals
        activeModal={legalModal}
        defaultTable={selectedTable}
        onClose={() => setLegalModal(null)}
      />
    </div>
  );
}
