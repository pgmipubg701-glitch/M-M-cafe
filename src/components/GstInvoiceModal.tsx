import { Printer, FileDown, X } from 'lucide-react';
import type { BillRecord } from '../types.ts';
import { formatBillDate, formatBillDateTime, formatBillTime, formatInr } from '../lib/api.ts';

interface GstInvoiceModalProps {
  bill: BillRecord | null;
  gstNumber?: string;
  onClose: () => void;
}

export function GstInvoiceModal({ bill, gstNumber = '27AABCM4821K1Z5', onClose }: GstInvoiceModalProps) {
  if (!bill) return null;

  const cgst = Number((bill.gstAmount / 2).toFixed(2));
  const sgst = Number((bill.gstAmount - cgst).toFixed(2));
  const billDate = formatBillDate(bill.createdAt);
  const billTime = formatBillTime(bill.createdAt);
  const billDateTime = formatBillDateTime(bill.createdAt);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#26342E]/45 p-4 backdrop-blur-[2px] print:static print:block print:bg-transparent print:p-0">
      <div className="print-sheet bistro-card max-h-[92vh] w-full max-w-xl overflow-y-auto p-5 sm:p-8 print:max-h-none print:overflow-visible">
        <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-2 border-b border-[#E7E5DF] pb-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-2 rounded-full bg-[#47725E] px-4 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-[#345646]"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Invoice
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-2 rounded-full border border-[#E7E5DF] bg-[#FBFAF7] px-4 py-2 text-xs font-semibold text-[#26342E] hover:bg-[#E8F0EB]"
            >
              <FileDown className="h-3.5 w-3.5" />
              Save PDF
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-[#718078] hover:bg-[#F5F3EC] hover:text-[#26342E]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="text-center">
          <h2 className="font-display text-2xl font-semibold text-[#26342E]">M&amp;M Restro Cafe</h2>
          <p className="mt-1 text-xs text-[#718078]">
            Pure Vegetarian Quiet Bistro · SAC 996331 · GSTIN: {gstNumber}
          </p>
          <p className="bistro-eyebrow mt-2 text-[#345646]">Tax Invoice</p>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 border-y border-[#E7E5DF] py-3.5 text-xs text-[#26342E] sm:grid-cols-2">
          <div>
            <p className="bistro-eyebrow">Invoice No</p>
            <p className="mt-0.5 font-semibold">{bill.invoiceNumber}</p>
            <p className="bistro-eyebrow mt-2.5">Table &amp; Guest</p>
            <p className="mt-0.5 font-medium">
              Table {bill.tableNumber} · {bill.customerName || 'Walk-in Guest'}
            </p>
            <p className="bistro-eyebrow mt-2.5">Payment</p>
            <p className="mt-0.5 font-medium">
              {bill.paymentMethod} ({bill.paymentStatus})
            </p>
          </div>
          <div className="sm:text-right">
            <p className="bistro-eyebrow">Bill Date</p>
            <p className="mt-0.5 font-semibold tabular-nums">{billDate}</p>
            <p className="bistro-eyebrow mt-2.5">Bill Time</p>
            <p className="mt-0.5 font-semibold tabular-nums">{billTime}</p>
            <p className="bistro-eyebrow mt-2.5">Cashier</p>
            <p className="mt-0.5 font-medium">{bill.cashierName}</p>
          </div>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#E7E5DF]">
                <th className="bistro-eyebrow py-2 pr-2">Item</th>
                <th className="bistro-eyebrow py-2 px-2 text-right">Qty</th>
                <th className="bistro-eyebrow py-2 px-2 text-right">Rate</th>
                <th className="bistro-eyebrow py-2 pl-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E5DF]/70">
              {bill.items.map((item, idx) => (
                <tr key={`${item.menuItemId}-${idx}`}>
                  <td className="py-2.5 pr-2 text-[#26342E]">{item.name}</td>
                  <td className="py-2.5 px-2 text-right tabular-nums">{item.quantity}</td>
                  <td className="py-2.5 px-2 text-right tabular-nums">{formatInr(item.priceInr)}</td>
                  <td className="py-2.5 pl-2 text-right font-semibold tabular-nums">
                    {formatInr(item.priceInr * item.quantity)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-5 space-y-1.5 border-t border-[#E7E5DF] pt-4 text-sm">
          <div className="flex justify-between text-[#718078]">
            <span>Item Subtotal</span>
            <span className="tabular-nums text-[#26342E]">{formatInr(bill.subtotal)}</span>
          </div>
          {bill.discountAmount > 0 && (
            <div className="flex justify-between text-[#345646]">
              <span>Discount</span>
              <span className="tabular-nums">- {formatInr(bill.discountAmount)}</span>
            </div>
          )}
          {bill.parcelCharge > 0 && (
            <div className="flex justify-between text-[#718078]">
              <span>Parcel / Packaging Charge</span>
              <span className="tabular-nums text-[#26342E]">{formatInr(bill.parcelCharge)}</span>
            </div>
          )}
          <div className="flex justify-between text-[#718078]">
            <span>CGST (2.5%)</span>
            <span className="tabular-nums text-[#26342E]">{formatInr(cgst)}</span>
          </div>
          <div className="flex justify-between text-[#718078]">
            <span>SGST (2.5%)</span>
            <span className="tabular-nums text-[#26342E]">{formatInr(sgst)}</span>
          </div>
          <div className="flex justify-between border-t border-[#E7E5DF] pt-2.5 text-base font-bold text-[#345646]">
            <span>Grand Total</span>
            <span className="tabular-nums">{formatInr(bill.totalAmount)}</span>
          </div>
        </div>

        <p className="mt-6 text-center text-xs text-[#718078] tabular-nums">
          Billed on {billDateTime} · Cashier: {bill.cashierName} · Thank you for dining pure vegetarian at M&amp;M Restro Cafe.
        </p>
      </div>
    </div>
  );
}
