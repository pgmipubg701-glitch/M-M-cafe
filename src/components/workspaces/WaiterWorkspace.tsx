import { useCallback, useEffect, useState } from 'react';
import { Bell, Check, RefreshCw, Utensils, X } from 'lucide-react';
import type { KitchenOrder, RestaurantTable, TableCall } from '../../types.ts';
import { apiRequest, formatInr, formatTimeShort } from '../../lib/api.ts';
import { useRealtimeSync } from '../../lib/realtime.ts';

interface WaiterWorkspaceProps {
  token: string;
  staffName: string;
}

export function WaiterWorkspace({ token, staffName }: WaiterWorkspaceProps) {
  const [calls, setCalls] = useState<TableCall[]>([]);
  const [orders, setOrders] = useState<KitchenOrder[]>([]);
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [liveAlert, setLiveAlert] = useState('');
  const [error, setError] = useState('');

  const showLiveAlert = useCallback((notice: string) => {
    setLiveAlert(notice);
    window.setTimeout(() => {
      setLiveAlert((curr) => (curr === notice ? '' : curr));
    }, 6000);
  }, []);

  const loadFloor = useCallback(async () => {
    try {
      const [callsRes, ordRes, tblRes] = await Promise.all([
        apiRequest<{ calls: TableCall[] }>('/api/waiter/calls', { token }),
        apiRequest<{ orders: KitchenOrder[] }>('/api/kds/orders', { token }),
        apiRequest<{ tables: RestaurantTable[] }>('/api/tables'),
      ]);
      setCalls(callsRes.calls);
      setOrders(ordRes.orders);
      setTables(tblRes.tables);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to refresh floor status.');
    }
  }, [token]);

  useEffect(() => {
    void loadFloor();
    const timer = window.setInterval(() => {
      void loadFloor();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [loadFloor]);

  useRealtimeSync({
    channel: 'staff',
    token,
    onEvent: (msg) => {
      if (msg.type === 'call:created' || msg.type === 'call:updated') {
        const incoming = msg.payload?.call as TableCall | undefined;
        if (incoming && typeof incoming.id === 'number') {
          setCalls((prev) => {
            const exists = prev.some((c) => c.id === incoming.id);
            const next = exists
              ? prev.map((c) => (c.id === incoming.id ? incoming : c))
              : [incoming, ...prev];
            return next.slice().sort((a, b) => b.id - a.id);
          });
          if (msg.type === 'call:created') {
            showLiveAlert(
              incoming.callType === 'Bill'
                ? `Table ${incoming.tableNumber} requested the bill`
                : `Table ${incoming.tableNumber} called for a waiter`
            );
            if (incoming.callType === 'Bill') {
              void loadFloor();
            }
          }
          return;
        }
        void loadFloor();
        return;
      }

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
          if (msg.type === 'order:updated' && incoming.status === 'Ready') {
            showLiveAlert(`KOT #${incoming.id} for Table ${incoming.tableNumber} is ready for pickup`);
          }
          if (msg.type === 'order:created') {
            void loadFloor();
          }
          return;
        }
        void loadFloor();
        return;
      }

      if (
        msg.type === 'table:updated' ||
        msg.type === 'bill:created' ||
        msg.type === 'bill:updated' ||
        msg.type === 'staff:updated' ||
        msg.type === 'data:deleted'
      ) {
        void loadFloor();
      }
    },
    onReconnect: () => {
      void loadFloor();
    },
  });

  const handleCallUpdate = async (callId: number, status: TableCall['status']) => {
    try {
      const res = await apiRequest<{ call: TableCall }>(`/api/waiter/calls/${callId}`, {
        method: 'PATCH',
        token,
        body: { status, assignedWaiter: staffName },
      });
      setCalls((prev) => prev.map((c) => (c.id === callId ? res.call : c)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update call.');
    }
  };

  const markOrderServed = async (orderId: number) => {
    try {
      const res = await apiRequest<{ order: KitchenOrder }>(`/api/kds/orders/${orderId}`, {
        method: 'PATCH',
        token,
        body: { status: 'Served', waiterName: staffName },
      });
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not mark served.');
    }
  };

  const openCalls = calls.filter((c) => c.status !== 'Resolved');
  const readyDeliveries = orders.filter((o) => o.status === 'Ready');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E7E5DF] pb-4">
        <div>
          <p className="bistro-eyebrow">Floor Service Console</p>
          <h2 className="mt-1 font-display text-2xl font-semibold text-[#26342E]">
            Table Calls, Deliveries &amp; Billing Overview
          </h2>
        </div>
        <button
          type="button"
          onClick={loadFloor}
          className="inline-flex items-center gap-1.5 rounded-full border border-[#E7E5DF] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#26342E] hover:border-[#47725E]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh Floor
        </button>
      </div>

      {liveAlert && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#C38B42]/40 bg-[#F9F1E4] px-4 py-3 text-sm font-semibold text-[#8C6200]">
          <span className="inline-flex min-w-0 items-center gap-2">
            <Bell className="h-4 w-4 shrink-0" />
            <span className="break-words">{liveAlert}</span>
          </span>
          <button
            type="button"
            onClick={() => setLiveAlert('')}
            className="rounded-lg p-1 text-[#8C6200] hover:bg-[#FFFFFF]/60"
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

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="bistro-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7E5DF] pb-3">
            <h3 className="font-display text-lg font-semibold text-[#26342E]">
              Live Table Calls
            </h3>
            <span className="rounded-full bg-[#F9F1E4] px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#C38B42]">
              {openCalls.length} active
            </span>
          </div>

          {openCalls.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#718078]">
              <Bell className="mx-auto mb-2 h-5 w-5 opacity-50" />
              No pending waiter or bill calls
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {openCalls.map((call) => (
                <div
                  key={call.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] p-3.5"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#26342E]">
                      Table {call.tableNumber} · {call.callType === 'Bill' ? 'Requested Bill' : 'Called Waiter'}
                    </p>
                    <p className="mt-0.5 text-xs text-[#718078]">
                      {call.status} · {formatTimeShort(call.createdAt)}
                      {call.assignedWaiter ? ` · ${call.assignedWaiter}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {call.status === 'Open' && (
                      <button
                        type="button"
                        onClick={() => handleCallUpdate(call.id, 'Acknowledged')}
                        className="rounded-full border border-[#E7E5DF] bg-[#FFFFFF] px-3.5 py-1.5 text-xs font-semibold text-[#26342E] hover:border-[#47725E]"
                      >
                        Acknowledge
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleCallUpdate(call.id, 'Resolved')}
                      className="inline-flex items-center gap-1 rounded-full bg-[#47725E] px-3.5 py-1.5 text-xs font-semibold text-[#FFFFFF] hover:bg-[#345646]"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Resolve
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bistro-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7E5DF] pb-3">
            <h3 className="font-display text-lg font-semibold text-[#26342E]">
              Kitchen Ready for Delivery
            </h3>
            <span className="rounded-full bg-[#E6F4EC] px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#1E6E46]">
              {readyDeliveries.length} ready
            </span>
          </div>

          {readyDeliveries.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#718078]">
              <Utensils className="mx-auto mb-2 h-5 w-5 opacity-50" />
              All ready dishes have been served
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {readyDeliveries.map((order) => (
                <div
                  key={order.id}
                  className="rounded-[12px] border border-[#E7E5DF] bg-[#E8F0EB]/60 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-[#26342E]">
                      Table {order.tableNumber} · KOT #{order.id}
                    </p>
                    <span className="rounded-full bg-[#E6F4EC] px-2.5 py-0.5 text-[11px] font-semibold text-[#1E6E46]">
                      Ready
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-[#26342E]">
                    {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                  </p>
                  <button
                    type="button"
                    onClick={() => markOrderServed(order.id)}
                    className="mt-3 rounded-full bg-[#47725E] px-4 py-1.5 text-xs font-semibold text-[#FFFFFF] hover:bg-[#345646]"
                  >
                    Mark Served
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="bistro-card p-5">
        <h3 className="font-display text-lg font-semibold text-[#26342E]">
          Live Floor &amp; Running Table Totals
        </h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {tables.map((t) => {
            const tableOrders = orders.filter(
              (o) => o.tableNumber === t.tableNumber && o.status !== 'Paid' && o.status !== 'Cancelled'
            );
            const runningTotal = tableOrders.reduce((acc, o) => acc + o.totalAmount, 0);
            return (
              <div
                key={t.tableNumber}
                className={`rounded-[14px] border p-4 ${
                  t.status === 'Billing'
                    ? 'border-[#C38B42] bg-[#F9F1E4]'
                    : t.status === 'Occupied'
                    ? 'border-[#47725E]/40 bg-[#E8F0EB]/70'
                    : 'border-[#E7E5DF] bg-[#F5F3EC]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-display text-base font-semibold text-[#26342E]">
                    Table {t.tableNumber}
                  </span>
                  <span className="text-xs font-semibold text-[#718078]">{t.status}</span>
                </div>
                <p className="mt-1 text-xs text-[#718078]">
                  {t.seats} seats {t.waiterName ? `· ${t.waiterName}` : ''}
                </p>
                <div className="mt-3 flex items-center justify-between border-t border-[#E7E5DF] pt-2.5 text-xs">
                  <span className="text-[#718078] tabular-nums">{tableOrders.length} active KOTs</span>
                  <span className="font-bold tabular-nums text-[#345646]">
                    {formatInr(runningTotal)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
