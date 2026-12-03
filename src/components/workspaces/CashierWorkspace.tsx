import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Printer, Receipt, RefreshCw } from 'lucide-react';
import type { BillRecord, KitchenOrder, OrderItem, PaymentMethod, RestaurantTable } from '../../types.ts';
import { apiRequest, formatBillDate, formatBillDateTime, formatBillTime, formatInr } from '../../lib/api.ts';
import { useRealtimeSync } from '../../lib/realtime.ts';
import { GstInvoiceModal } from '../GstInvoiceModal.tsx';

interface CashierWorkspaceProps {
  token: string;
  staffName: string;
}

const PAYMENT_OPTIONS: PaymentMethod[] = ['Cash', 'UPI', 'Card', 'Credit', 'Pending', 'Payment Failed'];

export function CashierWorkspace({ token }: CashierWorkspaceProps) {
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [orders, setOrders] = useState<KitchenOrder[]>([]);
  const [bills, setBills] = useState<BillRecord[]>([]);
  const [selectedTable, setSelectedTable] = useState<number>(1);
  const [discountAmount, setDiscountAmount] = useState<string>('0');
  const [parcelCharge, setParcelCharge] = useState<string>('0');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [invoiceBill, setInvoiceBill] = useState<BillRecord | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [billClockIso, setBillClockIso] = useState<string>(() => new Date().toISOString());

  const syncTimerRef = useRef<number | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [tblRes, ordRes, billRes] = await Promise.all([
        apiRequest<{ tables: RestaurantTable[] }>('/api/tables'),
        apiRequest<{ orders: KitchenOrder[] }>('/api/kds/orders', { token }),
        apiRequest<{ bills: BillRecord[] }>('/api/cashier/bills', { token }),
      ]);
      setTables(tblRes.tables);
      setOrders(ordRes.orders);
      setBills(billRes.bills);
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to load cashier ledger.',
      });
    }
  }, [token]);

  const scheduleSync = useCallback(() => {
    if (syncTimerRef.current !== null) return;
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null;
      void loadData();
    }, 100);
  }, [loadData]);

  useEffect(() => {
    void loadData();
    const timer = window.setInterval(() => {
      void loadData();
    }, 4000);
    const clockTimer = window.setInterval(() => {
      setBillClockIso(new Date().toISOString());
    }, 1000);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(clockTimer);
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
    };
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
        }
        scheduleSync();
        return;
      }

      if (
        msg.type === 'call:created' ||
        msg.type === 'call:updated' ||
        msg.type === 'table:updated' ||
        msg.type === 'bill:created' ||
        msg.type === 'bill:updated' ||
        msg.type === 'data:deleted'
      ) {
        scheduleSync();
      }
    },
    onReconnect: () => {
      void loadData();
    },
  });

  const activeTableOrders = useMemo(
    () =>
      orders.filter(
        (o) => o.tableNumber === selectedTable && o.status !== 'Paid' && o.status !== 'Cancelled'
      ),
    [orders, selectedTable]
  );

  const consolidatedItems = useMemo(() => {
    const map = new Map<string, OrderItem>();
    for (const o of activeTableOrders) {
      for (const it of o.items) {
        const key = `${it.menuItemId}:${it.name}:${it.priceInr}`;
        const prev = map.get(key);
        if (prev) prev.quantity += it.quantity;
        else map.set(key, { ...it });
      }
    }
    return Array.from(map.values());
  }, [activeTableOrders]);

  const subtotal = Number(
    consolidatedItems.reduce((acc, i) => acc + i.priceInr * i.quantity, 0).toFixed(2)
  );
  const discount = Math.max(0, Math.min(subtotal, Number(discountAmount) || 0));
  const parcel = Math.max(0, Number(parcelCharge) || 0);
  const taxable = Math.max(0, subtotal - discount + parcel);
  const gst = Number((taxable * 0.05).toFixed(2));
  const grandTotal = Number((taxable + gst).toFixed(2));

  const handleCreateBill = async (closeTable: boolean) => {
    if (consolidatedItems.length === 0) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ bill: BillRecord }>('/api/cashier/bills', {
        method: 'POST',
        token,
        body: {
          tableNumber: selectedTable,
          discountAmount: discount,
          parcelCharge: parcel,
          paymentMethod,
          customerName: customerName.trim() || 'Walk-in Guest',
          customerPhone: customerPhone.trim(),
          closeTable,
        },
      });
      setDiscountAmount('0');
      setParcelCharge('0');
      setCustomerName('');
      setCustomerPhone('');
      setInvoiceBill(res.bill);
      const billTimeLabel = formatBillDateTime(res.bill.createdAt);
      setFeedback({
        kind: 'ok',
        text: closeTable
          ? `Invoice ${res.bill.invoiceNumber} generated at ${billTimeLabel} and Table ${selectedTable} closed.`
          : `Invoice ${res.bill.invoiceNumber} saved at ${billTimeLabel} (${res.bill.paymentStatus}).`,
      });
      await loadData();
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to generate bill.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSettleBill = async (billId: number, method: PaymentMethod) => {
    try {
      const res = await apiRequest<{ bill: BillRecord }>(`/api/cashier/bills/${billId}`, {
        method: 'PATCH',
        token,
        body: { paymentStatus: 'Paid', paymentMethod: method },
      });
      setBills((prev) => prev.map((b) => (b.id === billId ? res.bill : b)));
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to update bill.',
      });
    }
  };

  return (
    <>
      <div className={`space-y-6 ${invoiceBill ? 'no-print' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E7E5DF] pb-4">
        <div>
          <p className="bistro-eyebrow">Cashier &amp; GST Invoicing</p>
          <h2 className="mt-1 font-display text-2xl font-semibold text-[#26342E]">
            Consolidated Table Billing
          </h2>
        </div>
        <button
          type="button"
          onClick={loadData}
          className="inline-flex items-center gap-1.5 rounded-full border border-[#E7E5DF] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#26342E] hover:border-[#47725E]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh Tables
        </button>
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

      {/* Table Selector Strip */}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-12">
        {tables.map((t) => {
          const openCount = orders.filter(
            (o) => o.tableNumber === t.tableNumber && o.status !== 'Paid' && o.status !== 'Cancelled'
          ).length;
          return (
            <button
              key={t.tableNumber}
              type="button"
              onClick={() => setSelectedTable(t.tableNumber)}
              className={`rounded-[12px] border p-2.5 text-left transition-colors ${
                selectedTable === t.tableNumber
                  ? 'border-[#47725E] bg-[#47725E] text-[#FFFFFF]'
                  : openCount > 0
                  ? 'border-[#C38B42]/60 bg-[#F9F1E4] text-[#26342E]'
                  : 'border-[#E7E5DF] bg-[#FFFFFF] text-[#718078]'
              }`}
            >
              <p className="text-xs font-bold tabular-nums">T{t.tableNumber}</p>
              <p className="mt-0.5 truncate text-[11px] opacity-90">
                {openCount > 0 ? `${openCount} KOT` : 'Clear'}
              </p>
            </button>
          );
        })}
      </div>

      {/* Consolidated Checkout Workspace */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="bistro-card min-w-0 p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7E5DF] pb-3">
            <h3 className="font-display text-lg font-semibold text-[#26342E]">
              Table {selectedTable} · Consolidated Items
            </h3>
            <span className="rounded-full bg-[#F5F3EC] px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#718078]">
              {activeTableOrders.length} active KOTs
            </span>
          </div>

          {consolidatedItems.length === 0 ? (
            <div className="py-14 text-center text-sm text-[#718078]">
              <Receipt className="mx-auto mb-2 h-6 w-6 opacity-50" />
              Table {selectedTable} has no open orders awaiting settlement.
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E7E5DF]">
                    <th className="bistro-eyebrow py-2 pr-2">Dish</th>
                    <th className="bistro-eyebrow py-2 px-2 text-right">Qty</th>
                    <th className="bistro-eyebrow py-2 px-2 text-right">Rate</th>
                    <th className="bistro-eyebrow py-2 pl-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7E5DF]">
                  {consolidatedItems.map((it, idx) => (
                    <tr key={idx}>
                      <td className="py-2.5 pr-2 font-medium text-[#26342E]">{it.name}</td>
                      <td className="py-2.5 px-2 text-right tabular-nums">{it.quantity}</td>
                      <td className="py-2.5 px-2 text-right tabular-nums text-[#718078]">
                        {formatInr(it.priceInr)}
                      </td>
                      <td className="py-2.5 pl-2 text-right font-bold tabular-nums text-[#345646]">
                        {formatInr(it.priceInr * it.quantity)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="bistro-card min-w-0 p-5 lg:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg font-semibold text-[#26342E]">
              Settlement &amp; GST Invoice
            </h3>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F5F3EC] px-3 py-1 text-xs font-medium tabular-nums text-[#718078]">
              <Clock className="h-3.5 w-3.5 text-[#47725E]" />
              {formatBillDateTime(billClockIso)}
            </span>
          </div>

          <div className="mt-4 space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="bistro-eyebrow block">Discount (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={discountAmount}
                  onChange={(e) => setDiscountAmount(e.target.value)}
                  className="mt-1 w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm tabular-nums focus:border-[#47725E] focus:outline-none"
                />
              </div>
              <div>
                <label className="bistro-eyebrow block">Parcel Charge (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={parcelCharge}
                  onChange={(e) => setParcelCharge(e.target.value)}
                  className="mt-1 w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm tabular-nums focus:border-[#47725E] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="bistro-eyebrow block">Payment Mode / Status</label>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {PAYMENT_OPTIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setPaymentMethod(opt)}
                    className={`rounded-full px-2.5 py-2 text-xs font-semibold transition-colors ${
                      paymentMethod === opt
                        ? 'bg-[#47725E] text-[#FFFFFF]'
                        : 'bg-[#F5F3EC] text-[#26342E] hover:bg-[#E8F0EB]'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="bistro-eyebrow block">Guest Name</label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Walk-in Guest"
                  className="mt-1 w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm focus:border-[#47725E] focus:outline-none"
                />
              </div>
              <div>
                <label className="bistro-eyebrow block">Phone</label>
                <input
                  type="text"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="Optional"
                  className="mt-1 w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm focus:border-[#47725E] focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5 border-t border-[#E7E5DF] pt-3 text-sm">
              <div className="flex justify-between text-[#718078]">
                <span>Bill Date &amp; Time</span>
                <span className="font-semibold tabular-nums text-[#26342E]">
                  {formatBillDate(billClockIso)} · {formatBillTime(billClockIso)}
                </span>
              </div>
              <div className="flex justify-between text-[#718078]">
                <span>Subtotal</span>
                <span className="font-semibold tabular-nums text-[#26342E]">{formatInr(subtotal)}</span>
              </div>
              <div className="flex justify-between text-[#718078]">
                <span>GST (5%: 2.5% CGST + 2.5% SGST)</span>
                <span className="font-semibold tabular-nums text-[#26342E]">{formatInr(gst)}</span>
              </div>
              <div className="flex justify-between border-t border-[#E7E5DF] pt-2 text-base font-bold text-[#345646]">
                <span>Payable Total</span>
                <span className="tabular-nums">{formatInr(grandTotal)}</span>
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-1 sm:flex-row">
              <button
                type="button"
                disabled={consolidatedItems.length === 0 || submitting}
                onClick={() => handleCreateBill(true)}
                className="flex-1 rounded-[12px] bg-[#47725E] py-3 text-xs font-semibold text-[#FFFFFF] hover:bg-[#345646] disabled:opacity-50"
              >
                Close Table &amp; Print Invoice
              </button>
              <button
                type="button"
                disabled={consolidatedItems.length === 0 || submitting}
                onClick={() => handleCreateBill(false)}
                className="rounded-[12px] border border-[#E7E5DF] bg-[#FFFFFF] px-4 py-3 text-xs font-semibold text-[#26342E] hover:bg-[#F5F3EC] disabled:opacity-50"
              >
                Hold Bill
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Recent Invoices */}
      <section className="bistro-card overflow-hidden">
        <div className="border-b border-[#E7E5DF] px-5 py-4">
          <h3 className="font-display text-lg font-semibold text-[#26342E]">Recent Invoices</h3>
        </div>
        {bills.length === 0 ? (
          <p className="p-6 text-sm text-[#718078]">No invoices generated yet today.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E7E5DF] bg-[#F5F3EC]">
                  <th className="bistro-eyebrow px-4 py-3">Invoice</th>
                  <th className="bistro-eyebrow px-4 py-3">Date &amp; Time</th>
                  <th className="bistro-eyebrow px-4 py-3">Table</th>
                  <th className="bistro-eyebrow px-4 py-3">Method / Status</th>
                  <th className="bistro-eyebrow px-4 py-3 text-right">Total</th>
                  <th className="bistro-eyebrow px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5DF]">
                {bills.map((bill) => (
                  <tr key={bill.id}>
                    <td className="px-4 py-3 text-xs font-semibold">{bill.invoiceNumber}</td>
                    <td className="px-4 py-3 text-xs tabular-nums text-[#718078] whitespace-nowrap">
                      {formatBillDateTime(bill.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#718078]">
                      Table {bill.tableNumber} · {bill.customerName}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          bill.paymentStatus === 'Paid'
                            ? 'bg-[#E6F4EC] text-[#1E6E46]'
                            : bill.paymentStatus === 'Payment Failed'
                            ? 'bg-[#F6EBE5] text-[#B43F3B]'
                            : 'bg-[#FEF7DC] text-[#8C6200]'
                        }`}
                      >
                        {bill.paymentMethod} · {bill.paymentStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums text-[#345646]">
                      {formatInr(bill.totalAmount)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-2">
                        {bill.paymentStatus !== 'Paid' && (
                          <button
                            type="button"
                            onClick={() => handleSettleBill(bill.id, 'UPI')}
                            className="rounded-full bg-[#E8F0EB] px-3 py-1 text-xs font-semibold text-[#345646] hover:bg-[#47725E] hover:text-white"
                          >
                            Mark Paid (UPI)
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setInvoiceBill(bill)}
                          className="inline-flex items-center gap-1 rounded-full border border-[#E7E5DF] bg-[#FFFFFF] px-3 py-1 text-xs font-semibold text-[#26342E] hover:border-[#47725E]"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          GST PDF
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      </div>

      <GstInvoiceModal bill={invoiceBill} onClose={() => setInvoiceBill(null)} />
    </>
  );
}
