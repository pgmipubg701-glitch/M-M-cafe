import { useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

export type LegalModalType = 'privacy' | 'terms' | 'delete' | null;

interface LegalModalsProps {
  activeModal: LegalModalType;
  defaultTable?: number;
  onClose: () => void;
  onDeleted?: () => void;
}

export function LegalModals({ activeModal, defaultTable = 1, onClose, onDeleted }: LegalModalsProps) {
  const [tableNumber, setTableNumber] = useState<string>(String(defaultTable));
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  if (!activeModal) return null;

  const handleDeleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ ok: boolean; removedRecords: number }>('/api/privacy/delete-data', {
        method: 'POST',
        body: {
          tableNumber: tableNumber ? Number(tableNumber) : undefined,
          email: email.trim() || undefined,
          phone: phone.trim() || undefined,
        },
      });
      setFeedback({
        type: 'ok',
        text: `Privacy request processed (${res.removedRecords} record${res.removedRecords === 1 ? '' : 's'} cleared).`,
      });
      onDeleted?.();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to clear records.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#26342E]/40 p-4 backdrop-blur-[2px]">
      <div className="bistro-card max-h-[88vh] w-full max-w-lg overflow-y-auto p-6">
        <div className="flex items-start justify-between gap-4 border-b border-[#E7E5DF] pb-4">
          <div>
            <p className="bistro-eyebrow">M&amp;M Restro Cafe · Guest Governance</p>
            <h3 className="mt-1 font-display text-2xl font-semibold text-[#26342E]">
              {activeModal === 'privacy' && 'Privacy Policy'}
              {activeModal === 'terms' && 'Terms of Service'}
              {activeModal === 'delete' && 'Delete My Data'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-2 text-[#718078] transition-colors hover:bg-[#F5F3EC] hover:text-[#26342E]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {activeModal === 'privacy' && (
          <div className="mt-5 space-y-4 text-sm leading-relaxed text-[#26342E]">
            <p>
              M&amp;M Restro Cafe is committed to respectful, minimal data collection. Walk-in table orders placed through our QR menu are grouped strictly by your selected table number (Tables 1–12) and require no phone number or personal account.
            </p>
            <p>
              Contact details submitted voluntarily for private event inquiries, table reservations, or named GST tax invoices are used exclusively to fulfill your dining or event request and are never sold or shared with third-party advertisers.
            </p>
            <p>
              You may request removal of your inquiry, reservation, or table service call logs at any time using the Delete My Data option in our footer.
            </p>
          </div>
        )}

        {activeModal === 'terms' && (
          <div className="mt-5 space-y-4 text-sm leading-relaxed text-[#26342E]">
            <p>
              All dishes served at M&amp;M Restro Cafe are 100% pure vegetarian, prepared in a dedicated vegetarian kitchen. Please inform our staff via order notes if you require strict Jain preparation or have nut, dairy, or gluten allergies.
            </p>
            <p>
              Menu prices are listed in Indian Rupees (INR). Applicable 5% GST (2.5% CGST + 2.5% SGST) is itemized on your order summary and final cashier invoice. Orders transmitted to the kitchen begin preparation immediately and cannot be cancelled once marked Preparing.
            </p>
            <p>
              Table QR ordering is intended for dine-in guests seated at Tables 1 through 12.
            </p>
          </div>
        )}

        {activeModal === 'delete' && (
          <form onSubmit={handleDeleteSubmit} className="mt-5 space-y-4">
            <p className="text-sm leading-relaxed text-[#718078]">
              Clear active table call logs for your table or permanently remove your contact records from event inquiries, reservations, and guest CRM.
            </p>
            <div>
              <label className="bistro-eyebrow block">Table Number (optional)</label>
              <select
                value={tableNumber}
                onChange={(e) => setTableNumber(e.target.value)}
                className="mt-1.5 w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm text-[#26342E] focus:border-[#47725E] focus:outline-none"
              >
                <option value="">None</option>
                {Array.from({ length: 12 }, (_, idx) => idx + 1).map((n) => (
                  <option key={n} value={n}>
                    Table {n}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="bistro-eyebrow block">Email Used for Inquiry (optional)</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="guest@example.com"
                className="mt-1.5 w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm text-[#26342E] focus:border-[#47725E] focus:outline-none"
              />
            </div>
            <div>
              <label className="bistro-eyebrow block">Phone Used for Reservation / Event (optional)</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 ..."
                className="mt-1.5 w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3 py-2 text-sm text-[#26342E] focus:border-[#47725E] focus:outline-none"
              />
            </div>

            {feedback && (
              <p
                className={`rounded-[12px] px-3.5 py-2.5 text-xs font-medium ${
                  feedback.type === 'ok'
                    ? 'bg-[#E6F4EC] text-[#1E6E46]'
                    : 'bg-[#F6EBE5] text-[#B43F3B]'
                }`}
              >
                {feedback.text}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-full border border-[#E7E5DF] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#26342E] hover:bg-[#F5F3EC]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-full bg-[#B43F3B] px-4 py-2 text-xs font-semibold text-[#FFFFFF] hover:opacity-90 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {submitting ? 'Removing...' : 'Erase My Data'}
              </button>
            </div>
          </form>
        )}

        {activeModal !== 'delete' && (
          <div className="mt-6 flex flex-wrap justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full bg-[#47725E] px-5 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-[#345646]"
            >
              Understood
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
