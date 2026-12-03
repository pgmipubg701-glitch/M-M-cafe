import { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCircle2, ChefHat, Clock, Printer, RefreshCw, X } from 'lucide-react';
import type { KitchenOrder, MenuItem, StaffMember } from '../../types.ts';
import { apiRequest, formatTimeShort } from '../../lib/api.ts';
import { useRealtimeSync } from '../../lib/realtime.ts';

interface ChefWorkspaceProps {
  token: string;
  staffName: string;
}

function getKdsBadgeClass(status: KitchenOrder['status']): string {
  if (status === 'New') return 'bg-[#FEF7DC] text-[#8C6200]';
  if (status === 'Preparing') return 'bg-[#E5F0FC] text-[#19569B]';
  if (status === 'Ready') return 'bg-[#E6F4EC] text-[#1E6E46]';
  return 'bg-[#EDEAE3] text-[#545E58]';
}

export function ChefWorkspace({ token }: ChefWorkspaceProps) {
  const [tab, setTab] = useState<'kds' | 'availability'>('kds');
  const [orders, setOrders] = useState<KitchenOrder[]>([]);
  const [waiters, setWaiters] = useState<StaffMember[]>([]);
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [kotOrder, setKotOrder] = useState<KitchenOrder | null>(null);
  const [liveAlert, setLiveAlert] = useState('');
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    try {
      const [ordRes, waiterRes, menuRes] = await Promise.all([
        apiRequest<{ orders: KitchenOrder[] }>('/api/kds/orders', { token }),
        apiRequest<{ waiters: StaffMember[] }>('/api/waiter/roster', { token }),
        apiRequest<{ items: MenuItem[] }>('/api/menu?all=1', { token }),
      ]);
      setOrders(ordRes.orders);
      setWaiters(waiterRes.waiters);
      setMenu(menuRes.items);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to refresh kitchen display.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadData();
    const timer = window.setInterval(() => {
      void loadData();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [loadData]);

  useRealtimeSync({
    channel: 'staff',
    token,
    onEvent: (msg) => {
      if (msg.type === 'order:created' || msg.type === 'order:updated') {
        const incoming = msg.payload?.order as KitchenOrder | undefined;
        if (incoming && typeof incoming.id === 'number') {
          setOrders((prev) => {
            const exists = prev.some((o) => o.id === incoming.id);
            const next = exists
              ? prev.map((o) => (o.id === incoming.id ? incoming : o))
              : [incoming, ...prev];
            return next.slice().sort((a, b) => b.id - a.id);
          });
          if (msg.type === 'order:created') {
            const notice = `New KOT #${incoming.id} received for Table ${incoming.tableNumber}`;
            setLiveAlert(notice);
            window.setTimeout(() => {
              setLiveAlert((curr) => (curr === notice ? '' : curr));
            }, 6000);
          }
          return;
        }
        void loadData();
        return;
      }

      if (
        msg.type === 'bill:created' ||
        msg.type === 'bill:updated' ||
        msg.type === 'menu:updated' ||
        msg.type === 'staff:updated' ||
        msg.type === 'data:deleted'
      ) {
        void loadData();
      }
    },
    onReconnect: () => {
      void loadData();
    },
  });

  const updateOrder = async (
    orderId: number,
    patch: { status?: KitchenOrder['status']; waiterName?: string | null }
  ) => {
    try {
      const res = await apiRequest<{ order: KitchenOrder }>(`/api/kds/orders/${orderId}`, {
        method: 'PATCH',
        token,
        body: patch,
      });
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update order.');
    }
  };

  const toggleDishAvailability = async (item: MenuItem) => {
    try {
      const res = await apiRequest<{ item: MenuItem }>(`/api/menu/${item.id}`, {
        method: 'PATCH',
        token,
        body: { available: !item.available },
      });
      setMenu((prev) => prev.map((m) => (m.id === item.id ? res.item : m)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle availability.');
    }
  };

  const newOrders = orders.filter((o) => o.status === 'New');
  const preparingOrders = orders.filter((o) => o.status === 'Preparing');
  const readyOrders = orders.filter((o) => o.status === 'Ready');

  const renderOrderCard = (order: KitchenOrder) => (
    <div key={order.id} className="bistro-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#E7E5DF] pb-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-[#26342E]">
              KOT #{order.id} · Table {order.tableNumber}
            </span>
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${getKdsBadgeClass(order.status)}`}>
              {order.status}
            </span>
          </div>
          <p className="mt-1 flex items-center gap-1 text-xs text-[#718078]">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            {formatTimeShort(order.createdAt)}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setKotOrder(order)}
          className="inline-flex items-center gap-1 rounded-full border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-1 text-xs font-semibold text-[#26342E] hover:border-[#47725E]"
        >
          <Printer className="h-3.5 w-3.5" />
          KOT
        </button>
      </div>

      <ul className="mt-3 space-y-1.5 text-sm text-[#26342E]">
        {order.items.map((item, idx) => (
          <li key={idx} className="flex justify-between gap-2">
            <span className="font-medium">
              <span className="font-bold text-[#345646]">{item.quantity}×</span> {item.name}
            </span>
          </li>
        ))}
      </ul>

      {order.notes && (
        <p className="mt-3 rounded-[10px] bg-[#F9F1E4] px-3 py-2 text-xs font-medium text-[#C38B42]">
          Note: {order.notes}
        </p>
      )}

      <div className="mt-4 space-y-2.5 border-t border-[#E7E5DF] pt-3">
        <div>
          <label className="bistro-eyebrow block">Assign Waiter</label>
          <select
            value={order.waiterName ?? ''}
            onChange={(e) => updateOrder(order.id, { waiterName: e.target.value || null })}
            className="mt-1 w-full rounded-[10px] border border-[#E7E5DF] bg-[#FBFAF7] px-2.5 py-1.5 text-xs text-[#26342E] focus:border-[#47725E] focus:outline-none"
          >
            <option value="">Unassigned</option>
            {waiters.map((w) => (
              <option key={w.id} value={w.name}>
                {w.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          {order.status === 'New' && (
            <button
              type="button"
              onClick={() => updateOrder(order.id, { status: 'Preparing' })}
              className="w-full rounded-[12px] bg-[#47725E] py-2.5 text-xs font-semibold text-[#FFFFFF] hover:bg-[#345646]"
            >
              Start Preparing
            </button>
          )}
          {order.status === 'Preparing' && (
            <button
              type="button"
              onClick={() => updateOrder(order.id, { status: 'Ready' })}
              className="w-full rounded-[12px] bg-[#47725E] py-2.5 text-xs font-semibold text-[#FFFFFF] hover:bg-[#345646]"
            >
              Mark Ready
            </button>
          )}
          {order.status === 'Ready' && (
            <div className="flex w-full items-center justify-center gap-1.5 rounded-[12px] bg-[#E6F4EC] py-2 text-xs font-semibold text-[#1E6E46]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Ready for Waiter Pickup
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E7E5DF] pb-4">
        <div>
          <p className="bistro-eyebrow">Kitchen Display System</p>
          <h2 className="mt-1 font-display text-2xl font-semibold text-[#26342E]">
            Live Kitchen Pass &amp; Availability
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setTab('kds')}
            className={`rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
              tab === 'kds'
                ? 'bg-[#47725E] text-[#FFFFFF]'
                : 'border border-[#E7E5DF] bg-[#FFFFFF] text-[#26342E]'
            }`}
          >
            Live KDS ({newOrders.length + preparingOrders.length + readyOrders.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('availability')}
            className={`rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
              tab === 'availability'
                ? 'bg-[#47725E] text-[#FFFFFF]'
                : 'border border-[#E7E5DF] bg-[#FFFFFF] text-[#26342E]'
            }`}
          >
            Dish Availability ({menu.filter((m) => !m.available).length} off)
          </button>
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#E7E5DF] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#26342E] hover:border-[#47725E]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {liveAlert && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#47725E]/30 bg-[#E8F0EB] px-4 py-3 text-sm font-semibold text-[#345646]">
          <span className="inline-flex min-w-0 items-center gap-2">
            <Bell className="h-4 w-4 shrink-0" />
            <span className="break-words">{liveAlert}</span>
          </span>
          <button
            type="button"
            onClick={() => setLiveAlert('')}
            className="rounded-lg p-1 text-[#345646] hover:bg-[#FFFFFF]/60"
            aria-label="Dismiss notification"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-[12px] bg-[#F6EBE5] px-4 py-3 text-sm font-medium text-[#B43F3B]">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-[#718078]">Loading kitchen tickets...</p>
      ) : tab === 'kds' ? (
        <div className="grid gap-6 lg:grid-cols-3">
          {[
            { title: 'New', count: newOrders.length, list: newOrders, badge: 'bg-[#FEF7DC] text-[#8C6200]' },
            { title: 'Preparing', count: preparingOrders.length, list: preparingOrders, badge: 'bg-[#E5F0FC] text-[#19569B]' },
            { title: 'Ready', count: readyOrders.length, list: readyOrders, badge: 'bg-[#E6F4EC] text-[#1E6E46]' },
          ].map((col) => (
            <div key={col.title} className="rounded-[16px] border border-[#E7E5DF] bg-[#F5F3EC] p-4">
              <div className="mb-4 flex items-center justify-between border-b border-[#E7E5DF] pb-2.5">
                <h3 className="font-display text-lg font-semibold text-[#26342E]">{col.title}</h3>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${col.badge}`}>
                  {col.count}
                </span>
              </div>
              {col.list.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#718078]">
                  <ChefHat className="mx-auto mb-2 h-5 w-5 opacity-50" />
                  No tickets in this stage
                </div>
              ) : (
                <div className="space-y-3">{col.list.map(renderOrderCard)}</div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="bistro-card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#E7E5DF] bg-[#F5F3EC]">
                <th className="bistro-eyebrow px-4 py-3">Dish</th>
                <th className="bistro-eyebrow px-4 py-3">Category</th>
                <th className="bistro-eyebrow px-4 py-3">Prep</th>
                <th className="bistro-eyebrow px-4 py-3 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E5DF]">
              {menu.map((item) => (
                <tr key={item.id} className="hover:bg-[#FBFAF7]">
                  <td className="px-4 py-3 font-medium text-[#26342E]">{item.name}</td>
                  <td className="px-4 py-3 text-xs text-[#718078]">
                    {item.category} · {item.subcategory}
                  </td>
                  <td className="px-4 py-3 text-xs tabular-nums text-[#718078]">{item.prepMins}m</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => toggleDishAvailability(item)}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                        item.available
                          ? 'bg-[#E6F4EC] text-[#1E6E46] hover:bg-[#47725E] hover:text-white'
                          : 'bg-[#F6EBE5] text-[#B43F3B] hover:bg-[#B43F3B] hover:text-white'
                      }`}
                    >
                      {item.available ? 'In Stock (Pause)' : 'Unavailable (Restore)'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Printable KOT Modal */}
      {kotOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#26342E]/45 p-4">
          <div className="print-sheet bistro-card w-full max-w-sm p-6 text-xs text-[#26342E]">
            <div className="no-print mb-4 flex items-center justify-between border-b border-[#E7E5DF] pb-3">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#47725E] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#345646]"
              >
                <Printer className="h-3.5 w-3.5" />
                Print KOT
              </button>
              <button
                type="button"
                onClick={() => setKotOrder(null)}
                className="rounded-lg p-1.5 text-[#718078] hover:bg-[#F5F3EC]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="text-center">
              <p className="font-display text-base font-bold">M&amp;M RESTRO CAFE</p>
              <p className="text-[#718078]">KITCHEN ORDER TICKET</p>
              <p className="mt-2 border-y border-dashed border-[#26342E] py-1.5 font-semibold">
                KOT #{kotOrder.id} · TABLE {kotOrder.tableNumber}
              </p>
            </div>

            <div className="mt-3 space-y-1">
              <p>Time: {new Date(kotOrder.createdAt).toLocaleTimeString('en-IN')}</p>
              <p>Waiter: {kotOrder.waiterName || 'Unassigned'}</p>
            </div>

            <div className="mt-3 border-y border-dashed border-[#26342E] py-2">
              {kotOrder.items.map((it, idx) => (
                <div key={idx} className="flex justify-between py-0.5">
                  <span>{it.name}</span>
                  <span className="font-bold">x{it.quantity}</span>
                </div>
              ))}
            </div>

            {kotOrder.notes && <p className="mt-2 font-bold">NOTE: {kotOrder.notes}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
